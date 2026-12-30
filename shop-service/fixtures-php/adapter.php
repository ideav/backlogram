<?php
use Bitrix\Main\Config\Option;
return static function ($action, $params) {
    if ($action !== 'Export') return false;
    $id = $params['MODULE_ID'];
    if (COption::GetOptionString($id,'included') !== 'Y') throw new RuntimeException('include.php');
    $catalog = COption::GetOptionInt($id,'OnCatalogChanged');
    $orders = COption::GetOptionInt($id,'OnOrderChanged');
    return ['id'=>$id,'author'=>'Демо','name'=>'Остатки','kind'=>'stock',
        'description'=>"Обновлений товаров — $catalog, заказов — $orders",
        'label'=>Option::get($id,'label'),'limit'=>max(1,min(1000000,COption::GetOptionInt($id,'stock',2))),
        'version'=>1+$catalog+$orders];
};
