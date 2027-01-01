<script setup lang="ts">
defineProps<{ name: string; size?: number }>()
const shapes: Record<string, string> = {
  settings:
    'M3 5h5m4 0h9M3 12h10m4 0h4M3 19h3m4 0h11M12 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.75 1.75M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.75-1.75',
  map: 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16 M15 5v16',
  guide:
    'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14 M6 9l3 .6 M15 9.6l3-.6 M6 13l3 .6 M15 13.6l3-.6',
  gallery: 'M3 4h18v16H3z M3 17l5-6 4 4 3-3 6 6 M16 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  crown: 'M4 17 2 7l6 4 4-8 4 8 6-4-2 10M5 20h14M4 17h16',
  achievements: 'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  plan: 'M6 21V7m0 8c9 0 12-1 12-8 M3 4l3-3 3 3-3 3z M15 4l3-3 3 3-3 3z M3 21h6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  archive: 'M3 4h18v5H3z M5 9v11h14V9 M10 13h4',
  close: 'M5 5l14 14 M19 5L5 19',
  menu: 'M3 5h18M3 12h18M3 19h18',
  eye: 'M2 12Q12-2 22 12 12 26 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  eyeOff: 'M3 3l18 18M2 12q3-5 6-5m4-2q6 0 10 7l-2 3M2 12q6 9 14 6M9 9a4 4 0 0 0 6 6',
  moon: 'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7v.5',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  up: 'M5 15l7-7 7 7',
  down: 'M5 9l7 7 7-7',
  back: 'M20 12H4l7-7M4 12l7 7',
  forward: 'M4 12h16l-7-7M20 12l-7 7',
  check: 'M4 12l5 5L20 6',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  locate: 'M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M12 2v5m0 10v5M2 12h5m10 0h5M11 12h2M12 11v2',
  full: 'M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6',
  fit: 'M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5',
  pin: 'M19 10q0 4-7 12-7-8-7-12a7 7 0 1 1 14 0 M14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  upload: 'M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5',
  undo: 'M4 11a8 8 0 1 1 2 7M4 4v7h7',
  external: 'M13 4h7v7M20 4 9 15M10 5H4v15h15v-6',
  scroll: 'M5 3h14v18l-3-2-4 2-4-2-3 2zM8 7h8M8 11h6M8 15h4',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
  diamond: 'M12 2 21 12 12 22 3 12z',
  star: 'M12 1c0 8-4 11-10 11 6 0 10 3 10 11 0-8 4-11 10-11-6 0-10-3-10-11z',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  progress: 'M6 3h12v18H6z M9 8h6M9 12h6M9 16h4',
  panel: 'M3 4h18v16H3z M9 4v16 M16 9l-3 3 3 3',
  heart: 'M12 21C7 16 2 13 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 5-5 8-10 13Z',
  expand: 'M3 9V3h6m12 6V3h-6M3 15v6h6m12-6v6h-6M7 17 17 7',
  cross: 'M12 2v20M2 12h20M5 5l14 14M5 19 19 5',
  leaf: 'M5 19C1 10 10 5 21 3c-1 12-6 19-16 16zm-3 3L16 8',
}
</script>
<template>
  <svg
    :width="size ?? 18"
    :height="size ?? 18"
    class="icon"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.65"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="shapes[name]" />
  </svg>
</template>
