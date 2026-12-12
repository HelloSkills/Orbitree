import { reactive } from 'vue'

export interface Subtask {
  id: string
  title: string
  done: boolean
}

export interface DemoNote {
  id: string
  title: string
  text: string
  image?: string
  subtasks?: Subtask[]
  links?: string[]
}

export interface DemoTopic {
  id: string
  title: string
  notes: DemoNote[]
  text?: string
  links?: string[]
  images?: string[]
}

export const topics = reactive<DemoTopic[]>([
  { id: 'new-group', title: 'Новая группа', notes: [], text: '', links: [], images: [] },
])

export const standaloneNotes = reactive<DemoNote[]>([])
