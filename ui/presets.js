import { t as tr } from '../core/lang.mjs'
import {
  siNuxt,
  siDocker,
  siSpring,
  siNodedotjs,
  siPython,
  siDjango,
  siFastapi,
  siFlask,
  siVite,
  siNextdotjs,
  siGo,
  siDotnet,
  siJavascript,
  siRedis,
  siPostgresql,
} from 'simple-icons'
import { Terminal, Layers } from 'lucide'
export const templates = {
  vite: ['Vite', tr('React, Vue, Svelte или JS'), siVite, '#b497ff', 5173, 'Frontend'],
  next: ['Next.js', tr('React с серверным рендерингом'), siNextdotjs, '#f3f5ff', 3000, 'Frontend'],
  nuxt: ['Nuxt', tr('Приложение на Vue'), siNuxt, '#39e2a2', 3000, 'Frontend'],
  node: ['Node.js', tr('Сценарий из package.json'), siNodedotjs, '#87d970', 3000],
  js: ['JavaScript', tr('Запуск файла через Node.js'), siJavascript, '#ffe371', 0],
  python: ['Python', tr('Скрипт или фоновая задача'), siPython, '#82bfff', 0],
  fastapi: ['FastAPI', tr('Python API через Uvicorn'), siFastapi, '#46dec7', 8000],
  django: ['Django', tr('Сервер разработки manage.py'), siDjango, '#73db9c', 8000],
  flask: ['Flask', tr('Локальный веб-сервер Python'), siFlask, '#e1e9fa', 5000],
  spring: ['Spring Boot', tr('Gradle или Maven'), siSpring, '#83d858', 8080],
  go: ['Go', tr('Приложение с go.mod'), siGo, '#51d4f5', 8080],
  dotnet: ['.NET', tr('Проект ASP.NET Core'), siDotnet, '#b79aff', 5000],
  compose: ['Docker Compose', tr('Выбрать сервисы из YAML'), Layers, '#72bfff', 0, tr('Инфраструктура')],
  image: ['Docker Image', tr('Контейнер из образа'), siDocker, '#65afff', 0, tr('Инфраструктура')],
  postgres: ['PostgreSQL', tr('База данных в Docker'), siPostgresql, '#70b7ff', 5432, tr('Инфраструктура')],
  redis: ['Redis', tr('Кэш в Docker'), siRedis, '#ff7467', 6379, tr('Инфраструктура')],
  custom: [tr('Своя команда'), tr('Любой другой процесс'), Terminal, '#cfb0ff', 0],
}
export const npmPresets = ['vite', 'nuxt', 'next', 'node']
export const pyPresets = ['python', 'fastapi', 'django', 'flask']
export function commandFor(kind, folder = {}, opts = {}) {
  const py = opts.python || folder.py || 'python'
  const port = Number(opts.port) || templates[kind]?.[4]
  const task = opts.task || folder.run || (kind === 'node' ? 'start' : 'dev')
  if (npmPresets.includes(kind)) return (opts.manager || folder.manager || 'npm') + ' run ' + task
  const file = opts.entry || folder.pythonEntry || 'main.py'
  switch (kind) {
    case 'python':
      return py + ' ' + file
    case 'fastapi':
      return (
        py + ' -m uvicorn ' + (opts.module || file.replace(/\.py$/, '') + ':app') + ' --reload --port ' + port
      )
    case 'django':
      return py + ' manage.py runserver 127.0.0.1:' + port
    case 'flask':
      return py + ' -m flask --app ' + file + ' run --port ' + port
    case 'js':
      return 'node ' + (opts.entry || folder.jsEntry || 'index.js')
    case 'go':
      return 'go run .'
    case 'dotnet':
      return 'dotnet run --urls http://localhost:' + port
    case 'spring':
      return (opts.build || folder.springBuild) === 'maven'
        ? (folder.mvn || 'mvn') + ' spring-boot:run'
        : (folder.gradle || 'gradle') + ' bootRun'
    default:
      return ''
  }
}
export function fromPreset(kind, f = {}, detected = false) {
  const [title, , , , port, group] = templates[kind]
  const image = kind === 'image' || kind === 'postgres' || kind === 'redis'
  const type = image ? 'image' : kind === 'spring' ? 'spring' : kind === 'compose' ? 'compose' : 'process'
  const name = detected ? f.name : kind === 'custom' ? '' : kind === 'image' ? '' : kind
  return {
    name,
    preset: kind,
    type,
    port,
    group: group || 'Backend',
    description: kind === 'custom' ? '' : title,
    env: {},
    dir: f.dir || '.',
    command: commandFor(kind, f),
    health: kind === 'spring' ? '/actuator/health' : '',
    ...(image
      ? {
          image: kind === 'redis' ? 'redis:7-alpine' : kind === 'postgres' ? 'postgres:17-alpine' : '',
          target: port,
        }
      : {}),
    ...(type === 'compose' ? { file: f.composeFiles?.[0] || 'compose.yaml' } : {}),
  }
}
