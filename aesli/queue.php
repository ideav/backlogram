<?php
declare(strict_types=1);
require_once __DIR__ . '/creators.php';
require_once __DIR__ . '/generate.php';

const FORMULA_QUEUE_DIR = '/run/aesli-queue';
const FORMULA_RESULT_TTL = 900;
const FORMULA_JOB_TTL = 3600;
const FORMULA_QUEUE_LIMIT = 24;

function formulaQueue(string $path = FORMULA_QUEUE_DIR . '/jobs.sqlite'): SQLite3
{
    $db = new SQLite3($path);
    $db->enableExceptions(true);
    $db->busyTimeout(2500);
    $db->exec("PRAGMA secure_delete = ON;
        CREATE TABLE IF NOT EXISTS jobs (
            id INTEGER PRIMARY KEY AUTOINCREMENT, ticket TEXT UNIQUE NOT NULL, owner TEXT NOT NULL,
            client TEXT NOT NULL, created INTEGER NOT NULL, question TEXT NOT NULL,
            state TEXT NOT NULL DEFAULT 'waiting', result TEXT, finished INTEGER,
            attempts INTEGER NOT NULL DEFAULT 0, ready INTEGER NOT NULL DEFAULT 0, started INTEGER
        );");
    $needsUpgrade = static fn() => !in_array('started', array_column(creatorQuery($db, 'PRAGMA table_info(jobs)', []), 'name'), true);
    if ($needsUpgrade()) {
        creatorWrite($db, static function () use ($db, $needsUpgrade) {
            if ($needsUpgrade()) $db->exec('ALTER TABLE jobs ADD COLUMN started INTEGER');
            return [];
        });
    }
    return $db;
}

function formulaStatus(SQLite3 $db, string $ticket, string $owner): array
{
    $row = creatorQuery($db, "SELECT state, result, finished, created,
        (SELECT count(*) FROM jobs earlier WHERE earlier.finished IS NULL AND earlier.id <= j.id) AS position,
        (SELECT avg(duration) FROM (SELECT finished-started AS duration FROM jobs
            WHERE state='done' AND started IS NOT NULL AND attempts=1 ORDER BY id DESC LIMIT 20)) AS typical,
        (SELECT CASE WHEN state='running' THEN started WHEN state='retrying' THEN ready END
            FROM jobs WHERE finished IS NULL ORDER BY id LIMIT 1) AS head_time
        FROM jobs j WHERE ticket=? AND owner=?", [$ticket, $owner])[0] ?? null;
    if (!$row || ($row['finished'] === null && $row['created'] <= time() - FORMULA_JOB_TTL)
        || ($row['finished'] !== null && $row['finished'] <= time() - FORMULA_RESULT_TTL)) {
        throw new DomainException();
    }
    if ($row['state'] === 'done') {
        return ['state' => 'done'] + json_decode($row['result'], true, 8, JSON_THROW_ON_ERROR);
    }
    if ($row['finished'] !== null) return ['state' => $row['state']];
    $seconds = max(3, min(60, (int)round($row['typical'] ?? 7)));
    $head = max(2, $seconds + ($row['head_time'] ?? time()) - time());
    return ['state' => $row['state'], 'position' => $row['position'],
        'etaSeconds' => $head + ($row['position'] - 1) * $seconds];
}

function processTicket(SQLite3 $db, array $input, string $account, string $secret, string $client): array
{
    $ticket = $input['ticket'] ?? null;
    if (!is_string($ticket) || !preg_match('/^[a-f0-9]{32}$/D', $ticket) ||
        !preg_match('/^[a-f0-9]{64}$/D', $secret)) {
        throw new InvalidArgumentException();
    }
    // Guest accounts may share both an ID and an Integram cookie.
    $owner = hash_hmac('sha256', $account, $secret);
    if ($input['action'] === 'generationStatus') {
        return formulaStatus($db, $ticket, $owner);
    }
    if ($input['action'] === 'cancelGeneration') {
        return creatorWrite($db, static function () use ($db, $ticket, $owner) {
            // Retain the ticket so a delayed submission cannot resurrect a cancelled job.
            creatorQuery($db, "UPDATE jobs SET state='cancelled', question='', finished=?
                WHERE ticket=? AND owner=? AND finished IS NULL AND state IN ('waiting','retrying') AND created>?",
                [time(), $ticket, $owner, time() - FORMULA_JOB_TTL]);
            return formulaStatus($db, $ticket, $owner);
        });
    }
    $question = formulaQuestion($input['question'] ?? null);
    return creatorWrite($db, static function () use ($db, $ticket, $owner, $client, $question) {
        // A lost acknowledgement must not consume another slot or another rate-limit token.
        if (creatorQuery($db, 'SELECT 1 FROM jobs WHERE ticket=?', [$ticket])) {
            return formulaStatus($db, $ticket, $owner);
        }
        expireFormulas($db);
        $now = time();
        $minute = intdiv($now, 60) * 60;
        $key = hash('sha256', $minute . ':' . $client);
        $load = creatorQuery($db, 'SELECT count(*) AS total, count(CASE WHEN client=? THEN 1 END) AS own
            FROM jobs WHERE created>=?', [$key, $minute])[0];
        $pending = $db->querySingle('SELECT count(*) FROM jobs WHERE finished IS NULL');
        if ($load['own'] >= 6 || $load['total'] >= 16 || $pending >= FORMULA_QUEUE_LIMIT) {
            throw new FormulaBusy();
        }
        creatorQuery($db, 'INSERT INTO jobs(ticket,owner,client,created,question) VALUES(?,?,?,?,?)',
            [$ticket, $owner, $key, $now, $question]);
        return formulaStatus($db, $ticket, $owner);
    });
}

// The worker holds an exclusive process lock, never a database transaction during inference.
// A replacement worker reclaims the oldest unfinished row after a crash.
function nextFormula(SQLite3 $db, ?callable $infer = null): bool
{
    $job = creatorQuery($db, 'SELECT id,ticket,question,attempts,ready FROM jobs WHERE finished IS NULL ORDER BY id LIMIT 1')[0] ?? null;
    if (!$job || $job['ready'] > time()) return false;
    $id = $job['id'];
    // Cancellation may win between selection and claim. Never infer from a stale row.
    creatorQuery($db, "UPDATE jobs SET state='running', started=?, attempts=attempts+1
        WHERE id=? AND ticket=? AND finished IS NULL", [time(), $id, $job['ticket']]);
    if (!$db->changes()) return false;
    $json = '';
    try {
        if ($job['attempts'] >= 3) throw new RuntimeException();
        $json = json_encode(generateFormula($job['question'], $infer), JSON_THROW_ON_ERROR);
        $state = 'done';
    } catch (FormulaUnclear $e) {
        $state = 'unclear';
    } catch (Throwable $e) {
        if ($job['attempts'] < 2) {
            // Allow for the model service's ten-second restart delay.
            $ready = time() + ($job['attempts'] === 0 ? 3 : 12);
            creatorQuery($db, "UPDATE jobs SET state='retrying', ready=? WHERE id=? AND ticket=?", [$ready, $id, $job['ticket']]);
            return false;
        }
        $state = 'failed';
    }
    creatorQuery($db, "UPDATE jobs SET state=?,result=?,question='',finished=? WHERE id=? AND ticket=?",
        [$state, $json, time(), $id, $job['ticket']]);
    return true;
}

function expireFormulas(SQLite3 $db): void
{
    creatorQuery($db, 'DELETE FROM jobs WHERE finished<=? OR (finished IS NULL AND created<=?)',
        [time() - FORMULA_RESULT_TTL, time() - FORMULA_JOB_TTL]);
}
