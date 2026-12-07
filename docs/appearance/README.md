# Оформление доски

В шапке Orbitree кнопка **«Оформление»** открывает дровер с тремя вкладками. Во **«Внешнем виде»** выбирают тему интерфейса, палитру графа и фон холста. В **«Физике»** меняют вид и скорость связей, а также анимацию связки при перетаскивании заметки. Во **«Возможностях»** настраивают бесконечный холст, дыхание графа и магнитное поле.

- [Руководство](guide.md) объясняет, как пользоваться дровером и где найти нужную настройку.
- [Спецификация](spec.md) описывает поведение, включая адаптив, анимации, жесты и сохранение настроек.
- [Оглавление документации](../README.md).

## Где находится код

| Файл | За что отвечает |
| --- | --- |
| [AppearanceDrawer.vue](../../frontend/src/workspace/AppearanceDrawer.vue) | Кнопка в шапке, дровер, вкладки, элементы настроек и переходы между панелями. |
| [Workspace.vue](../../frontend/src/workspace/Workspace.vue) | Связывает настройки дровера с доской и передаёт их в отрисовку графа. |
| [useAppearance.ts](../../frontend/src/workspace/useAppearance.ts) | Варианты настроек, значения по умолчанию и сохранение в браузере. |
| [useAppearanceTabSwipe.ts](../../frontend/src/workspace/useAppearanceTabSwipe.ts) | Перетягивание соседней вкладки и выбор вкладки при отпускании. |
| [CanvasEdges.vue](../../frontend/src/workspace/CanvasEdges.vue) и [LinkAnimation.vue](../../frontend/src/workspace/LinkAnimation.vue) | Отрисовка связей на доске и анимация связки при перетаскивании. |
| [dropdown-opacity.css](../../frontend/src/styles/dropdown-opacity.css) | Общий переход для раскрытия и сворачивания ползунков. |

## Как переиспользовать раскрытие по высоте

Стили `dropdownOpacity` уже подключены в [main.ts](../../frontend/src/main.ts). Оберните блок в Vue `Transition` и задайте высоту вместе с отступами, которые должны исчезать при сворачивании.

```vue
<Transition name="dropdownOpacity">
  <div v-show="expanded" :inert="!expanded" class="dropdown-opacity"
    style="--dropdown-opacity-height: 48px">
    <!-- Содержимое блока -->
  </div>
</Transition>
```

Если родитель использует `gap`, держите исчезающий отступ внутри блока. Так соседний элемент не прыгнет при его скрытии.
