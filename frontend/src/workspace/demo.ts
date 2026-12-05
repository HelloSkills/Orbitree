import { reactive } from 'vue'

export interface DemoNote {
  id: string
  title: string
  text: string
  image?: string
  links?: string[]
}

export interface DemoTopic {
  id: string
  title: string
  notes: DemoNote[]
}

export const topics = reactive<DemoTopic[]>([
  { id: 'new-group', title: 'Новая группа', notes: [] },
])

export const standaloneNotes = reactive<DemoNote[]>([])
