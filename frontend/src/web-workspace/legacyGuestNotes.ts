import type { DemoNote } from '../workspace/demo'

// Older browser boards could save these starter notes before making any user edits.
const legacyStarterNotes: ReadonlyMap<string, Omit<DemoNote, 'id'>> = new Map([
  ['preview', { title: 'Обновить превью виртуальной карты на главном экране', text: 'Проверить, читается ли номер карты на фиолетовом фоне, и выровнять подпись под балансом.', image: '/demo/card-preview.png' }],
  ['limits', { title: 'Лимиты по карте', text: 'Вынести дневной лимит и остаток в одну строку.' }],
  ['freeze', { title: 'Статус замороженной карты', text: 'Показать, что карту можно снова активировать.' }],
  ['hero', { title: 'Проверить первый экран лендинга на ноутбуке', text: 'Убедиться, что заголовок и основное действие видны без прокрутки.', image: '/demo/landing-preview.png' }],
  ['copy', { title: 'Сократить описание', text: 'Уложить пользу продукта в одно предложение.' }],
  ['links', { title: 'Проверить ссылки перед запуском', text: 'Пройти основной путь от первого экрана до регистрации.' }],
  ['onboarding-steps', { title: 'Упростить первые шаги', text: 'Сократить количество экранов до первого полезного действия.' }],
  ['onboarding-hints', { title: 'Подсказки в интерфейсе', text: 'Показать короткие подсказки там, где пользователь впервые создаёт задачу.' }],
  ['onboarding-review', { title: 'Проверить сценарий', text: 'Пройти весь путь нового пользователя на компьютере и телефоне.' }],
])

export function isUserNote(note: DemoNote): boolean {
  const starter = legacyStarterNotes.get(note.id)
  return !starter || starter.title !== note.title || starter.text !== note.text || starter.image !== note.image
}
