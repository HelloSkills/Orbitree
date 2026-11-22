import { reactive } from 'vue'

export interface DemoNote {
  id: string
  title: string
  text: string
  image?: string
}

export interface DemoTopic {
  id: string
  title: string
  notes: DemoNote[]
}

export const topics = reactive<DemoTopic[]>([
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
  {
    id: 'onboarding',
    title: 'Онбординг клиентов',
    notes: [
      { id: 'onboarding-steps', title: 'Упростить первые шаги', text: 'Сократить количество экранов до первого полезного действия.' },
      { id: 'onboarding-hints', title: 'Подсказки в интерфейсе', text: 'Показать короткие подсказки там, где пользователь впервые создаёт задачу.' },
      { id: 'onboarding-review', title: 'Проверить сценарий', text: 'Пройти весь путь нового пользователя на компьютере и телефоне.' },
    ],
  },
])

export const standaloneNotes = reactive<DemoNote[]>([])
