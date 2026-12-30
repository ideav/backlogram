<?php
namespace Example\Stock;
use Bitrix\Main\{Event,EventResult};
use Bitrix\Main\Config\Option;

class Observer {
    public static function changed(Event $event) {
        $row = $event->getParameter('FIELDS');
        if (isset($row['phone']) || isset($row['requestId']) || !$event->getParameter('EVENT_ID'))
            return new EventResult(EventResult::ERROR);
        $name = $event->getEventType();
        Option::set('example.stock',$name,Option::get('example.stock',$name,0)+1);
        if ($name === 'OnCatalogChanged') Option::set('example.stock','stock',$row['stock']);
        return new EventResult(EventResult::SUCCESS);
    }
}
