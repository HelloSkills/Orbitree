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

export function createBoardState() {
  return {
    topics: reactive<DemoTopic[]>([{ id: 'new-group', title: 'Новая группа', notes: [] }]),
    standaloneNotes: reactive<DemoNote[]>([]),
  }
}

export type BoardState = ReturnType<typeof createBoardState>
