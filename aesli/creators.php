<?php
declare(strict_types=1);

// #1341. Keep the grammar, precedence and sample inputs in sync with formula.js.
final class CreatorFormula
{
    private const PRIORITY = ['+' => 1, '-' => 1, '*' => 2, '/' => 2, '^' => 3];
    private array $tokens;
    private array $used = [];
    private int $pos = 0;

    public function validate(string $expr, int $fields): void
    {
        preg_match_all('~\d+\.\d+|\d+|\.\d+|[a-z]+|[^ ]~', $expr, $matches);
        $this->tokens = $matches[0];
        if (count($this->tokens) > 100) {
            throw new InvalidArgumentException('Formula too long');
        }
        $this->used = [];
        $this->pos = 0;
        $run = $this->expression(1, 1);
        if ($this->pos !== count($this->tokens) || count($this->used) !== $fields || max(array_keys($this->used)) >= $fields) {
            throw new InvalidArgumentException('Invalid formula or fields');
        }
        $examples = [
            [2, 3, 4, 5, 6, 7], [6, 5, 4, 3, 2, 1], [100, 10, 5, 2, 3, 4],
            [0.5, 0.4, 0.3, 0.2, 0.1, 0], [-1, -2, -3, -4, -5, -6], [0, 0, 0, 0, 0, 0],
        ];
        foreach (array_unique($this->tokens) as $token) {
            if (is_numeric($token)) {
                $n = (float)$token;
                $examples[] = array_map(static fn($i) => $n + $i, range(1, 6));
                $examples[] = array_map(static fn($i) => -$n - $i, range(1, 6));
            }
        }
        foreach ($examples as $values) {
            try {
                $run($values);
                return;
            } catch (DomainException $e) {
                // A denominator or root may be undefined only for this example.
            }
        }
        throw new InvalidArgumentException('Undefined for all examples');
    }

    private static function finite(float $value): float
    {
        if (!is_finite($value)) {
            throw new DomainException();
        }
        return $value;
    }

    private function expression(int $minimum, int $depth): callable
    {
        if ($depth > 100) {
            throw new InvalidArgumentException('Formula too deep');
        }
        $result = $this->operand($depth);
        while (($priority = self::PRIORITY[$this->tokens[$this->pos] ?? ''] ?? 0) >= $minimum) {
            $op = $this->tokens[$this->pos++];
            $left = $result;
            $right = $this->expression($op === '^' ? $priority : $priority + 1, $depth + 1);
            $result = static function ($values) use ($op, $left, $right) {
                $a = $left($values);
                $b = $right($values);
                switch ($op) {
                    case '+': return self::finite($a + $b);
                    case '-': return self::finite($a - $b);
                    case '*': return self::finite($a * $b);
                    case '^': return self::finite(pow($a, $b));
                    case '/':
                        if ($b == 0) {
                            throw new DomainException();
                        }
                        return self::finite($a / $b);
                }
            };
        }
        return $result;
    }

    private function operand(int $depth): callable
    {
        $token = $this->tokens[$this->pos++] ?? '';
        if ($token === '+' || $token === '-') {
            $inner = $this->expression(3, $depth + 1);
            return $token === '+' ? $inner : static fn($v) => -$inner($v);
        }
        if (is_numeric($token)) {
            return static fn($v) => (float)$token;
        }
        if (preg_match('/^[a-f]$/D', $token)) {
            $index = ord($token) - ord('a');
            $this->used[$index] = true;
            return static fn($v) => $v[$index];
        }
        if ($token !== '(' && (!in_array($token, ['min', 'max', 'sqrt', 'abs', 'round'], true)
            || ($this->tokens[$this->pos++] ?? '') !== '(')) {
            throw new InvalidArgumentException('Invalid operand');
        }
        $args = [$this->expression(1, $depth + 1)];
        while (($this->tokens[$this->pos] ?? '') === ',') {
            ++$this->pos;
            $args[] = $this->expression(1, $depth + 1);
        }
        $multi = $token === 'min' || $token === 'max';
        if (($this->tokens[$this->pos++] ?? '') !== ')'
            || ($multi ? count($args) < 2 || count($args) > 6 : count($args) !== 1)) {
            throw new InvalidArgumentException('Invalid arguments');
        }
        if ($multi) {
            return static function ($v) use ($args, $token) {
                $numbers = array_map(static fn($arg) => $arg($v), $args);
                return $token === 'min' ? min($numbers) : max($numbers);
            };
        }
        $inner = $args[0];
        switch ($token) {
            case '(': return $inner;
            case 'sqrt': return static fn($v) => self::finite(sqrt($inner($v)));
            case 'abs': return static fn($v) => abs($inner($v));
            case 'round': return static function ($v) use ($inner) {
                $n = $inner($v);
                // Math.round rounds a tie toward positive infinity.
                return $n - floor($n) >= 0.5 ? ceil($n) : floor($n);
            };
        }
    }
}

// Identity comes exclusively from the verified Integram session.
function creatorSpec($spec): array
{
    $field = static function ($s, int $min, int $max): string {
        if (!is_string($s) || preg_match('/[<>\p{Cc}\x{202a}-\x{202e}\x{2066}-\x{2069}]/u', $s) !== 0) {
            throw new InvalidArgumentException('Invalid field');
        }
        // Match formula.js string lengths and trimming, including non-BMP text.
        $length = strlen(mb_convert_encoding($s, 'UTF-16LE', 'UTF-8')) / 2;
        $s = preg_replace('/^[\s\x{feff}]+|[\s\x{feff}]+$/u', '', $s);
        if ($length > $max || ($min && $s === '')) {
            throw new InvalidArgumentException('Invalid length');
        }
        return $s;
    };
    $labels = $spec['labels'] ?? null;
    if (!is_array($spec) || !is_array($labels) || count($labels) < 1 || count($labels) > 6
        || array_keys($labels) !== range(0, count($labels) - 1)) {
        throw new InvalidArgumentException('Invalid labels');
    }
    $labels = array_map(static fn($s) => $field($s, 1, 40), $labels);
    $expr = $field($spec['expr'] ?? null, 1, 200);
    $keys = array_map(static fn($s) => mb_strtolower($s, 'UTF-8'), $labels);
    if (count(array_unique($keys)) !== count($labels) || !preg_match('~^[a-z0-9 .,+*/^()\-]+$~D', $expr)) {
        throw new InvalidArgumentException('Invalid formula');
    }
    (new CreatorFormula())->validate($expr, count($labels));
    // Whitelist and normalize keys before publishing or comparing submissions.
    return [
        'title' => $field($spec['title'] ?? null, 1, 80),
        'unit' => $field($spec['unit'] ?? null, 0, 20),
        'labels' => $labels,
        'expr' => $expr,
    ];
}

function creatorQuery(SQLite3 $db, string $sql, array $params = []): array
{
    $stmt = $db->prepare($sql);
    foreach ($params as $i => $value) {
        $stmt->bindValue($i + 1, $value, is_int($value) ? SQLITE3_INTEGER : SQLITE3_TEXT);
    }
    $result = $stmt->execute();
    $rows = [];
    if ($result->numColumns()) {
        while ($row = $result->fetchArray(SQLITE3_ASSOC)) {
            $rows[] = $row;
        }
    }
    $stmt->close();
    return $rows;
}

function creatorWrite(SQLite3 $db, callable $write): array
{
    $db->exec('BEGIN IMMEDIATE');
    try {
        $result = $write();
        $db->exec('COMMIT');
        return $result;
    } catch (Throwable $e) {
        $db->exec('ROLLBACK');
        throw $e;
    }
}

function creators(SQLite3 $db, int $uid, string $role, array $input): array
{
    $action = $input['action'] ?? null;
    $public = in_array($action, ['feed', 'event'], true);
    $moderation = in_array($action, ['queue', 'approve', 'reject'], true);
    if ((!$public && ($uid <= 0 || !in_array($role, ['user', 'admin'], true)))
        || ($moderation && $role !== 'admin')) {
        throw new DomainException('Forbidden');
    }
    $id = $input['id'] ?? null;
    if (in_array($action, ['approve', 'reject', 'event'], true) && (!is_int($id) || $id <= 0)) {
        throw new InvalidArgumentException('Invalid id');
    }

    $db->enableExceptions(true);
    $db->busyTimeout(3000);
    $db->exec("CREATE TABLE IF NOT EXISTS creator_history (
        id INTEGER PRIMARY KEY, author INTEGER NOT NULL, snapshot TEXT NOT NULL, date INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS creator_history_owner ON creator_history(author, id);
    CREATE TABLE IF NOT EXISTS creator_tools (
        id INTEGER PRIMARY KEY, author INTEGER NOT NULL, content TEXT NOT NULL,
        status TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS creator_tools_owner ON creator_tools(author);
    CREATE UNIQUE INDEX IF NOT EXISTS creator_unique_tool ON creator_tools(content)
        WHERE status <> 'rejected';
    CREATE TABLE IF NOT EXISTS creator_events (
        day INTEGER NOT NULL, tool INTEGER NOT NULL, kind TEXT NOT NULL, visit TEXT NOT NULL,
        PRIMARY KEY(day, tool, kind, visit)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS creator_events_tool ON creator_events(tool, day);");

    $day = intdiv(time(), 86400);
    $since = $day - 29;
    if ($action === 'history') {
        $rows = creatorQuery($db, 'SELECT snapshot, date FROM creator_history
            WHERE author = ? ORDER BY id DESC LIMIT 50', [$uid]);
        return ['items' => array_map(static fn($r) =>
            json_decode($r['snapshot'], true) + ['date' => $r['date']], $rows)];
    }
    if ($action === 'save') {
        $spec = creatorSpec($input['spec'] ?? null);
        $values = $input['values'] ?? null;
        if (!is_array($values) || array_keys($values) !== array_keys($spec['labels'])) {
            throw new InvalidArgumentException('Invalid values');
        }
        foreach ($values as $v) {
            if ((!is_int($v) && !is_float($v)) || !is_finite($v)) {
                throw new InvalidArgumentException('Invalid number');
            }
        }
        $snapshot = json_encode(compact('spec', 'values'), JSON_THROW_ON_ERROR);
        return creatorWrite($db, static function () use ($db, $uid, $snapshot) {
            creatorQuery($db, 'INSERT INTO creator_history(author,snapshot,date) VALUES(?,?,?)',
                [$uid, $snapshot, (int)(microtime(true) * 1000)]);
            creatorQuery($db, 'DELETE FROM creator_history WHERE author = ? AND id <=
                (SELECT id FROM creator_history WHERE author = ? ORDER BY id DESC LIMIT 1 OFFSET 50)', [$uid, $uid]);
            return ['ok' => true];
        });
    }
    if ($action === 'submit') {
        if (array_key_exists('code', $input)) {
            $code = $input['code'];
            if (array_key_exists('spec', $input) || !is_string($code) || !preg_match('/^v1\.[0-7]\.[0-7]$/D', $code)) {
                throw new InvalidArgumentException('Invalid code');
            }
            $tool = ['code' => $code];
        } else {
            $tool = ['spec' => creatorSpec($input['spec'] ?? null)];
        }
        $content = json_encode($tool, JSON_THROW_ON_ERROR);
        $status = $role === 'admin' ? 'approved' : 'pending';
        return creatorWrite($db, static function () use ($db, $uid, $content, $status) {
            creatorQuery($db, 'INSERT OR IGNORE INTO creator_tools(author,content,status) VALUES(?,?,?)',
                [$uid, $content, $status]);
            $own = creatorQuery($db, "SELECT id,status FROM creator_tools
                WHERE content = ? AND author = ? AND status <> 'rejected'", [$content, $uid]);
            if (!$own) {
                throw new InvalidArgumentException('Duplicate proposal');
            }
            return $own[0];
        });
    }
    if ($action === 'approve' || $action === 'reject') {
        creatorQuery($db, "UPDATE creator_tools SET status = ? WHERE id = ? AND status = 'pending'",
            [$action === 'approve' ? 'approved' : 'rejected', $id]);
        if (!$db->changes()) {
            throw new InvalidArgumentException('Not pending');
        }
        return ['ok' => true];
    }
    if ($action === 'event') {
        $kind = $input['kind'] ?? null;
        $visit = $input['visit'] ?? null;
        if (!in_array($kind, ['view', 'open', 'change', 'save'], true)
            || !is_string($visit) || !preg_match('/^[a-f0-9]{16}$/iD', $visit)) {
            throw new InvalidArgumentException('Invalid event');
        }
        return creatorWrite($db, static function () use ($db, $uid, $id, $kind, $visit, $day, $since) {
            creatorQuery($db, 'DELETE FROM creator_events WHERE day < ?', [$since]);
            // Bound untrusted client data to 5,000 sessions per tool, day and step.
            creatorQuery($db, "INSERT OR IGNORE INTO creator_events(day,tool,kind,visit)
                SELECT ?,id,?,? FROM creator_tools WHERE id = ? AND status = 'approved' AND author <> ?
                AND (SELECT count(*) FROM creator_events WHERE day = ? AND tool = ? AND kind = ?) < 5000",
                [$day, $kind, strtolower($visit), $id, $uid, $day, $id, $kind]);
            if ($kind === 'view' && $db->changes()) {
                creatorQuery($db, 'UPDATE creator_tools SET views = views + 1 WHERE id = ?', [$id]);
            }
            return ['ok' => true];
        });
    }

    if ($action === 'feed') {
        // Alternate the first 20 impressions with established tools. Give each
        // author one turn before a second submission by the same author.
        $rows = creatorQuery($db, "WITH turns AS (
            SELECT id,content,views,views < 20 AS fresh,
                row_number() OVER (PARTITION BY author,views < 20 ORDER BY views,random()) AS turn
            FROM creator_tools WHERE status = 'approved'
        ) SELECT id,content,fresh FROM turns ORDER BY
            row_number() OVER (PARTITION BY fresh ORDER BY turn,views,random()), fresh DESC LIMIT 100");
    } elseif ($action === 'queue') {
        $rows = creatorQuery($db, "SELECT id,content,0 AS fresh FROM creator_tools WHERE status = 'pending' ORDER BY id");
    } elseif ($action === 'stats') {
        $rows = creatorQuery($db, "SELECT t.id,t.content,t.status,t.views < 20 AND t.status = 'approved' AS fresh,
            count(CASE WHEN e.kind = 'view' THEN 1 END) AS view,
            count(CASE WHEN e.kind = 'open' THEN 1 END) AS open,
            count(CASE WHEN e.kind = 'change' THEN 1 END) AS change,
            count(CASE WHEN e.kind = 'save' THEN 1 END) AS save
            FROM creator_tools t LEFT JOIN creator_events e ON e.tool = t.id AND e.day BETWEEN ? AND ?
            WHERE t.author = ? GROUP BY t.id ORDER BY t.id DESC", [$since, $day, $uid]);
    } else {
        throw new InvalidArgumentException('Unknown action');
    }
    $items = [];
    foreach ($rows as $row) {
        $tool = json_decode($row['content'], true);
        unset($row['content']);
        $row['fresh'] = (bool)$row['fresh'];
        $items[] = $row + $tool;
    }
    return ['items' => $items];
}
