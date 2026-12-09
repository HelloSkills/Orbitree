import { createApp } from 'vue'
import App from './App.vue'
import './styles/dropdown-opacity.css'
import { appTooltipDirective } from './workspace/appTooltip'

createApp(App).directive('app-tooltip', appTooltipDirective).mount('#app')
