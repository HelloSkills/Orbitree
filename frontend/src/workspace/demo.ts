export interface DemoNote {
  id: string
  title: string
  text: string
  image?: string
}

interface DemoTopic {
  id: string
  title: string
  notes: DemoNote[]
}

export const topics: DemoTopic[] = [
  {
    id: 'cards',
    title: 'Редизайн карт',
    notes: [
      { id: 'preview', title: 'Обновить превью виртуальной карты на главном экране', text: 'Проверить, читается ли номер карты на фиолетовом фоне, и выровнять подпись под балансом.', image: '/demo/card-preview.png' },
      { id: 'limits', title: 'Лимиты по карте', text: 'Вынести дневной лимит и остаток в одну строку.' },
      { id: 'freeze', title: 'Статус замороженной карты', text: 'Показать, что карту можно снова активировать.' },
    ],
  },
  {
    id: 'landing',
    title: 'Запуск лендинга',
    notes: [
      { id: 'hero', title: 'Проверить первый экран лендинга на ноутбуке', text: 'Убедиться, что заголовок и основное действие видны без прокрутки.', image: '/demo/landing-preview.png' },
      { id: 'copy', title: 'Сократить описание', text: 'Уложить пользу продукта в одно предложение.' },
      { id: 'links', title: 'Проверить ссылки перед запуском', text: 'Пройти основной путь от первого экрана до регистрации.' },
    ],
  },
]
