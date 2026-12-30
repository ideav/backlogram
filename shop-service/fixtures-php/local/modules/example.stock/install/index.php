<?php
use Bitrix\Main\{EventManager,ModuleManager};
use Bitrix\Main\Localization\Loc;
use Bitrix\Main\Config\Option;

class example_stock extends CModule {
    public $MODULE_ID = 'example.stock';
    public function __construct() {
        Loc::loadMessages(__FILE__);
        $this->MODULE_NAME = Loc::getMessage('EXAMPLE_NAME');
        require __DIR__.'/version.php';
        $this->MODULE_VERSION = $arModuleVersion['VERSION'];
    }
    public function DoInstall() {
        ModuleManager::registerModule($this->MODULE_ID);
        Option::set($this->MODULE_ID,'label',$this->MODULE_NAME);
        foreach (['OnCatalogChanged','OnOrderChanged'] as $event)
            EventManager::getInstance()->registerEventHandler('shop.bridge',$event,$this->MODULE_ID,
                \Example\Stock\Observer::class,'changed');
    }
    public function DoUninstall() {
        foreach (['OnCatalogChanged','OnOrderChanged'] as $event)
            EventManager::getInstance()->unRegisterEventHandler('shop.bridge',$event,$this->MODULE_ID,
                \Example\Stock\Observer::class,'changed');
        Option::delete($this->MODULE_ID);
        ModuleManager::unRegisterModule($this->MODULE_ID);
    }
}
