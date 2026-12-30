<?php
// Run in a separate PHP process under a dedicated account. Only trusted operators can supply paths.
if (PHP_SAPI !== 'cli') exit(1);
use Bitrix\Main\{Event, EventResult, Loader, ModuleManager};

umask(0077);
ini_set('display_errors','0');
ob_start();
function shopError($text) { throw new RuntimeException($text); }
function shopJson($value) { return json_encode($value,JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR); }

function shopSnapshot($path, $module, &$state, $adapter, $file) {
    $path = realpath($path);
    if (!$path || !is_file($path) || ($state['database'] ?? $path) !== $path)
        shopError('Проверьте соответствие магазина базе.');
    $db = new SQLite3($path,SQLITE3_OPEN_READONLY);
    $db->enableExceptions(true);
    $db->busyTimeout(3000);
    $db->exec('PRAGMA trusted_schema=OFF; BEGIN');
    $sent = 0;
    $queries = [
        'OnCatalogChanged'=>'SELECT id,name,category,price,stock,active,version FROM products ORDER BY id',
        'OnOrderChanged'=>'SELECT id,createdAt,method,items,total,status,paid FROM orders ORDER BY id'
    ];
    if (!isset($state['database'], $state['source'])) {
        // Check both projections before committing the source. Keep checkpoints pending until all events succeed.
        foreach ($queries as $sql) $db->prepare($sql);
        $state['database'] = $path;
        $state['source'] ??= bin2hex(random_bytes(16));
        shopSave($file,$state);
    }
    foreach ($queries as $eventName=>$sql) {
        $rows = $db->query($sql);
        while ($row = $rows->fetchArray(SQLITE3_ASSOC)) {
            if (isset($row['items'])) {
                $items = json_decode($row['items'],true,32,JSON_THROW_ON_ERROR);
                $row['items'] = array_map(static fn($item)=>array_intersect_key($item,
                    array_flip(['id','name','price','quantity'])), $items);
            }
            $id = $row['id'];
            $hash = hash('sha256',shopJson($row));
            [$previous,$last] = $state['sent'][$eventName][$id] ?? [null,0];
            if ($previous === $hash) continue;
            $key = hash('sha256',shopJson([$state['source'],$module,$eventName,$id,$last+1,$hash]));
            $payload = ['EVENT_ID'=>$key,'IS_NEW'=>$previous === null,'FIELDS'=>$row];
            if ($adapter) {
                if ($adapter($eventName,$payload) !== true) shopError('Адаптер отклонил событие.');
            } else {
                $event = new Event('shop.bridge',$eventName,$payload);
                $event->send();
                $handled = false;
                foreach ($event->getResults() as $result) {
                    if ($result->getType() === EventResult::ERROR) shopError('Модуль отклонил событие.');
                    if ($result->getType() === EventResult::SUCCESS) $handled = true;
                }
                if (!$handled) shopError('Нет подтверждения обработчика события.');
            }
            $state['sent'][$eventName][$id] = [$hash,$last+1];
            ++$sent;
        }
    }
    $db->exec('COMMIT');
    $db->close();
    return ['sent'=>$sent];
}

function shopSave($file,$state) {
    $data = shopJson($state);
    $tmp = $file.'.'.bin2hex(random_bytes(8)).'.tmp';
    try {
        if (file_put_contents($tmp,$data) !== strlen($data) || !rename($tmp,$file))
            shopError('Ошибка сохранения состояния.');
    } finally {
        if (is_file($tmp)) unlink($tmp);
    }
}

function shopBridge($args) {
    global $APPLICATION, $USER, $DB, $DOCUMENT_ROOT;
    [, $mode, $root, $id, $store, $action, $param, $extra] = array_pad($args,8,null);
    $root = realpath($root ?: '');
    $store = realpath($store ?: '');
    if (count($args)<6 || !$args[2] || !$args[4] || !in_array($mode,['local','core'],true) || !$root || !$store ||
        !is_dir($store) || !is_dir($root) || !preg_match('/^[a-z][a-z0-9_]{0,39}\.[a-z][a-z0-9_]{0,39}$/D',$id) ||
        !in_array($action,['status','install','uninstall','sync','export'],true))
        shopError('См. MARKETPLACE.md. Укажите режим, корень, код модуля, каталог состояния и действие.');
    $prefix = $root.DIRECTORY_SEPARATOR;
    if (str_starts_with($store.DIRECTORY_SEPARATOR,$prefix))
        shopError('Состояние должно находиться вне корня сайта.');
    $file = $store.'/'.$id.'.json';
    $lock = fopen($file.'.lock','c');
    if (!$lock || !flock($lock,LOCK_EX|LOCK_NB)) shopError('Мост уже работает.');
    $identity = [$mode,$root,$id];
    $state = is_file($file) ? json_decode(file_get_contents($file),true,32,JSON_THROW_ON_ERROR)
        : ['identity'=>$identity,'source'=>bin2hex(random_bytes(16))];
    if (($state['identity'] ?? null) !== $identity) shopError('Состояние другого магазина или режима.');

    $DOCUMENT_ROOT = $_SERVER['DOCUMENT_ROOT'] = $root;
    $prolog = $root.'/bitrix/modules/main/include/prolog_before.php';
    if ($mode === 'local') {
        if (is_file($prolog)) shopError('Для установленной CMS используйте core.');
        define('SHOP_LOCAL_MODULE',$id);
        define('B_PROLOG_INCLUDED',true);
        define('LANGUAGE_ID','ru');
        define('SITE_ID','s1');
        require __DIR__.'/php-compat.php';
        ShopRuntime::$data = $state['runtime'] ?? [];
        foreach (['local','bitrix'] as $base) {
            $dir = realpath($root.'/'.$base.'/modules/'.$id);
            if ($dir && str_starts_with($dir,$prefix)) {
                ShopRuntime::$dir = $dir;
                break;
            }
        }
        if (!isset(ShopRuntime::$dir)) shopError('Нет каталога модуля.');
    } else {
        if (!is_file($prolog)) shopError('Не найдено ядро CMS.');
        if (in_array($action,['install','uninstall'],true)) shopError('Управляйте модулем через панель CMS.');
        chdir($root);
        $_SERVER['HTTP_HOST'] = $_SERVER['SERVER_NAME'] = getenv('SHOP_PHP_HOST') ?: 'localhost';
        $_SERVER['REQUEST_URI'] = '/';
        $_SERVER['REQUEST_METHOD'] = 'GET';
        define('NO_KEEP_STATISTIC',true);
        define('NO_AGENT_CHECK',true);
        require $prolog;
    }
    $installed = ModuleManager::isModuleInstalled($id);
    if ($action === 'install' || $action === 'uninstall') {
        $install = $action === 'install';
        if ($installed === $install) shopError('Модуль уже в требуемом состоянии.');
        require ShopRuntime::$dir.'/install/index.php';
        $class = str_replace('.','_',$id);
        $module = new $class();
        if (!$module instanceof CModule || $module->MODULE_ID !== $id) shopError('Неверный код модуля.');
        $ok = $install ? $module->DoInstall() : $module->DoUninstall();
        if ($ok === false || ModuleManager::isModuleInstalled($id) !== $install)
            shopError('Установка или удаление не завершены.');
        $installed = $install;
        if (!$install) unset($state['sent']);
    }
    if ($action === 'status' || $action === 'install' || $action === 'uninstall') {
        $output = ['module'=>$id,'installed'=>$installed];
    } else {
        if (!$installed || !Loader::includeModule($id)) shopError('Подключение модуля не удалось.');
        $path = $action === 'export' ? $param : $extra;
        if ($path && (!realpath($path) || !is_file($path))) shopError('Укажите локальный файл адаптера.');
        $adapter = $path ? require realpath($path) : null;
        if ($path && !is_callable($adapter)) shopError('Проверьте адаптер.');
        if ($action === 'export') {
            if (!$adapter) shopError('Укажите путь к адаптеру.');
            $output = $adapter('Export',['MODULE_ID'=>$id]);
            if (!is_array($output)) shopError('Нужен массив данных.');
        } else {
            $output = shopSnapshot($param,$id,$state,$adapter,$file);
        }
    }
    if ($mode === 'local') $state['runtime'] = ShopRuntime::$data;
    $json = shopJson($output);
    shopSave($file,$state);
    return $json;
}
try {
    $output = shopBridge($argv);
    while (ob_get_level() && @ob_end_clean()) {}
    fwrite(STDOUT,$output.PHP_EOL);
} catch (Throwable $error) {
    while (ob_get_level() && @ob_end_clean()) {}
    fwrite(STDERR,'Ошибка моста PHP. '.$error->getMessage().PHP_EOL);
    exit(1);
}
