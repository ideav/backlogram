<?php
// Operator-only runtime for a single trusted module. Never load inside the CMS.
namespace {
    if (PHP_SAPI !== 'cli' || !defined('SHOP_LOCAL_MODULE')) exit(1);

    // The standalone runtime exchanges UTF-8 JSON even on Windows.
    if (!defined('BX_UTF')) define('BX_UTF',true);

    final class ShopRuntime {
        public static array $data = [];
        public static string $dir;
        public static array $handlers = [];

        public static function own($id) {
            if ($id !== SHOP_LOCAL_MODULE) throw new RuntimeException('Модуль не подключён.');
        }
    }
    #[AllowDynamicProperties]
    class CModule {
        public function IsInstalled() { return IsModuleInstalled($this->MODULE_ID); }
        public function Add() { RegisterModule($this->MODULE_ID); return true; }
        public function Remove() { UnRegisterModule($this->MODULE_ID); return true; }
        public static function IncludeModule($id) {
            if (!IsModuleInstalled($id)) return false;
            $file = ShopRuntime::$dir.'/include.php';
            if (is_file($file)) require_once $file;
            return true;
        }
        public static function AddAutoloadClasses($id, $classes) {
            ShopRuntime::own($id);
            spl_autoload_register(static function ($name) use ($classes) {
                if (isset($classes[$name])) require_once ShopRuntime::$dir.'/'.$classes[$name];
            });
        }
    }
    function IsModuleInstalled($id) { return $id === SHOP_LOCAL_MODULE && !empty(ShopRuntime::$data['installed']); }
    function RegisterModule($id) {
        ShopRuntime::own($id);
        ShopRuntime::$data['installed'] = true;
    }
    function UnRegisterModule($id) {
        ShopRuntime::own($id);
        ShopRuntime::$data['installed'] = false;
        unset(ShopRuntime::$data['handlers']);
    }
    function RegisterModuleDependences($from, $event, $to, $class, $method, $sort = 100) {
        ShopRuntime::own($to);
        ShopRuntime::$data['handlers'][$from][$event][$class.'::'.$method] = (int)$sort;
    }
    function UnRegisterModuleDependences($from, $event, $to, $class, $method) {
        ShopRuntime::own($to);
        unset(ShopRuntime::$data['handlers'][$from][$event][$class.'::'.$method]);
    }
    function AddEventHandler($from, $event, $handler, $sort = 100) {
        ShopRuntime::$handlers[$from][$event][] = [$sort, $handler];
        return array_key_last(ShopRuntime::$handlers[$from][$event]);
    }
    function GetModuleEvents($from, $event, $asArray=false) {
        $callbacks = ShopRuntime::$handlers[$from][$event] ?? [];
        foreach (ShopRuntime::$data['handlers'][$from][$event] ?? [] as $method=>$sort)
            $callbacks[] = [$sort,$method];
        usort($callbacks, static fn($a,$b)=>$a[0]<=>$b[0]);
        $rows = array_map(static fn($entry)=>[
            'FROM_MODULE_ID'=>$from,'MESSAGE_ID'=>$event,'SORT'=>$entry[0],'CALLBACK'=>$entry[1]
        ],$callbacks);
        if ($asArray) return $rows;
        return new class($rows) {
            private int $index = 0;
            public function __construct(private array $rows) {}
            public function Fetch() { return $this->rows[$this->index++] ?? false; }
        };
    }
    function ExecuteModuleEventEx($event, $params=[]) {
        // Keep references supplied by legacy event callers.
        return call_user_func_array($event['CALLBACK'],$params);
    }
    class COption {
        public static function GetOptionString($id,$key,$default='') {
            return \Bitrix\Main\Config\Option::get($id, $key, $default);
        }
        public static function SetOptionString($id,$key,$value) {
            \Bitrix\Main\Config\Option::set($id, $key, $value);
            return true;
        }
        public static function GetOptionInt($id,$key,$default=0) { return (int)self::GetOptionString($id,$key,$default); }
        public static function SetOptionInt($id,$key,$value) { return self::SetOptionString($id,$key,(int)$value); }
        public static function RemoveOption($id,$key='') {
            \Bitrix\Main\Config\Option::delete($id, $key === '' ? [] : ['name'=>$key]);
        }
    }
    function GetMessage($key, $params=[]) { return \Bitrix\Main\Localization\Loc::getMessage($key,$params); }
    function IncludeModuleLangFile($file) { \Bitrix\Main\Localization\Loc::loadMessages($file); }
    spl_autoload_register(static function ($class) {
        $prefix = str_replace('.', '\\', SHOP_LOCAL_MODULE).'\\';
        $name = strtolower($class);
        if (!str_starts_with($name,$prefix)) return;
        $path = str_replace('\\','/',substr($name,strlen($prefix)));
        if (!preg_match('~^[a-z0-9_/]+$~D',$path)) return;
        $file = ShopRuntime::$dir.'/lib/'.$path.'.php';
        if (is_file($file)) require_once $file;
    });
}

namespace Bitrix\Main {
    class Loader {
        public static function includeModule($id) { return \CModule::IncludeModule($id); }
        public static function registerAutoLoadClasses($id,$classes) { \CModule::AddAutoloadClasses($id,$classes); }
    }
    class ModuleManager {
        public static function isModuleInstalled($id) { return \IsModuleInstalled($id); }
        public static function registerModule($id) { \RegisterModule($id); }
        public static function unRegisterModule($id) { \UnRegisterModule($id); }
    }
    class EventManager {
        public static function getInstance() { static $manager; return $manager ??= new self; }
        public function registerEventHandler(...$args) { \RegisterModuleDependences(...$args); }
        public function unRegisterEventHandler(...$args) { \UnRegisterModuleDependences(...$args); }
        public function addEventHandler(...$args) { return \AddEventHandler(...$args); }
    }
    class EventResult {
        const SUCCESS=1, ERROR=2;
        public function __construct(private $type, private $parameters=null) {}
        public function getType() { return $this->type; }
        public function getParameters() { return $this->parameters; }
    }
    class Event {
        private array $results = [];
        public function __construct(private $from, private $name, private array $parameters=[]) {}
        public function getParameter($key) { return $this->parameters[$key] ?? null; }
        public function getParameters() { return $this->parameters; }
        public function getEventType() { return $this->name; }
        public function getModuleId() { return $this->from; }
        public function getResults() { return $this->results; }
        public function addResult(EventResult $result) { $this->results[] = $result; }
        public function send() {
            foreach (\GetModuleEvents($this->from,$this->name,true) as $handler) {
                $result = \ExecuteModuleEventEx($handler,[$this]);
                if ($result instanceof EventResult) $this->addResult($result);
            }
        }
    }
}
namespace Bitrix\Main\Config {
    class Option {
        public static function get($id, $key, $default='', $site=false) {
            \ShopRuntime::own($id);
            return \ShopRuntime::$data['options'][(string)$site][$key] ?? (string)$default;
        }
        public static function set($id, $key, $value, $site='') {
            \ShopRuntime::own($id);
            \ShopRuntime::$data['options'][(string)$site][$key] = (string)$value;
        }
        public static function delete($id, $filter=[]) {
            \ShopRuntime::own($id);
            foreach (array_keys(\ShopRuntime::$data['options'] ?? []) as $site) {
                if (isset($filter['site_id']) && (string)$site !== (string)$filter['site_id']) continue;
                if (isset($filter['name'])) unset(\ShopRuntime::$data['options'][$site][$filter['name']]);
                else unset(\ShopRuntime::$data['options'][$site]);
            }
        }
    }
}
namespace Bitrix\Main\Localization {
    class Loc {
        private static array $messages = [];
        public static function loadMessages($file) {
            self::loadLanguageFile($file);
        }
        public static function loadLanguageFile($file, $language=null) {
            if ($language !== null && $language !== LANGUAGE_ID) return [];
            $source = realpath($file);
            if (!$source || !str_starts_with($source,\ShopRuntime::$dir.DIRECTORY_SEPARATOR)) return [];
            $relative = substr($source,strlen(\ShopRuntime::$dir));
            $lang = \ShopRuntime::$dir.'/lang/'.LANGUAGE_ID.$relative;
            if (is_file($lang)) {
                $MESS = [];
                include $lang;
                self::$messages = $MESS + self::$messages;
                return $MESS;
            }
            return [];
        }
        public static function getMessage($key, $params=[]) {
            $message = self::$messages[$key] ?? $GLOBALS['MESS'][$key] ?? null;
            return $message === null ? null : strtr($message,$params ?: []);
        }
    }
}
