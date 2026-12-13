import DefaultEstimate from './DefaultEstimate';

/* Единая точка входа: «Смета по умолчанию» теперь везде открывает
   сгруппированный экран (аккордеоны, перетаскивание, импорт Excel).
   Старая реализация удалена — она полностью заменена DefaultEstimate. */
export default function EstimateSettings({ onBack }: { onBack: () => void }) {
  return <DefaultEstimate onBack={onBack} />;
}