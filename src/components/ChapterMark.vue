<script setup lang="ts">
import { reading } from '../reading.ts'
import type { Palette } from '../domain/reading.ts'

defineProps<{ palette: Palette }>()

const strokes: Record<Palette, string> = {
  cabin:
    'M39 32 52 20 66 32M42 29v13h21V29M49 42V32h6v10M42 28l2-7v4M10 33q16-2 31 4m23 0q21-3 32-2M23 35l4-13 5 14m-7-7-3 4h10m42 4 4-15 6 14m-9-7-3 4h12',
  shards: 'M8 36l37-8-6 13 16-27-3 28 12-16 3 10 29-4M29 18l5 9-9 3zm40 26 12-9-8 11zM49 17l2-10-9 4z',
  blade:
    'M2 36q15 0 30-4l35-15 2 9-36 9-16-1 46-12m3-9 5 19M69 20l20-7 2 4-21 6M75 20l-1-2m5-2 1 3m5-5 1 3M33 40l22-3 35 2',
  stair: 'M4 40h24v-5h10v-5h10v-5h9v-6h9v-5h9v-4h22M58 41V25m6 16V22m7 19V18M78 41V14m6 26V14M9 44l85-2',
  veil: 'M3 33q27-9 40-3t20 0q4-7-6-16-11-8-17 3t-2 24q-2-11 6-21t11 1q-6 14 0 22t12-4q6-12 31-8M48 21v4m4-3v3',
  moon: 'M9 32q43-3 51 3t36-3M63 12a16 16 0 1 0 8 22q-19 3-8-22zM29 19v10m-4-5h8m52-4v8m-3-4h6m-49-8v3m-2-1h4',
  claw: 'M5 33l31-1 17-19q-12 23-22 31l6-10 6-2M63 10 42 44l11-13m24-17L55 44l13-12 30-1',
  briar:
    'M1 36q25-7 52-3Q76 36 97 12M22 32l-9-8m25 8 9-16-2 12m13 5 9 10-3-11M74 29l2-17-6 9M81 25l12 3-6-7M37 32Q29 19 20 21q4 10 17 11M56 32Q51 17 60 8q6 15-4 24',
  chain:
    'M0 32h21m-6 0 9-7c10-5 17 2 10 8l-7 6c-11 5-18-1-12-7M29 33l18-8q8-1 7 6l-16 8q-9 2-9-6M49 33l18-8q9-1 5 7l-14 7q-10 2-9-6M68 32l12-7c8-3 15 3 10 8l-10 6c-10 3-16-2-12-7M84 33h17',
  lace: 'M5 31q25 19 46-3t43 4M15 37q27-18 35-6t37 2M50 32Q26 7 33 14t17 18q13-27 18-15T50 32l8 12M47 33l-7 9',
  crown:
    'M6 35h29l-4-18 10 11 10-21 10 21 10-10-5 18h27M36 39l29 1M45 30l6-10 5 10M51 4v-4m13 9 4-5M39 9l-4-4',
  thorns:
    'M0 35q35-14 63-3t36-6M18 30l-8-10 11 9m10 0 9-17-4 14m6 2 10 15-4-15m9 2q-2-13 9-20l-3 20M76 36l-5 7 9-7M87 34l-6-13 10 10M17 35Q55 13 89 40m-49-7q-13 9-19 7 3-9 19-7',
  ash: 'M5 37q37 3 47-4t8-21Q42 32 58 35q8 2 8-10 7 7 1 13h28M33 35q-7-6 3-18-1 8 6 10M40 42l22-2m13-28-2 2m5 6 2-4m-35-3 2-3',
  still: 'M7 32h26L51 14l18 18h25M41 32l10-10 10 10-10 10-10-10M51 4v12M51 29v7',
}
</script>
<template>
  <svg
    v-if="reading.illustrated"
    class="chapter-mark"
    viewBox="0 0 104 50"
    fill="none"
    stroke="currentColor"
    stroke-width="1.05"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="strokes[palette]" />
    <path
      :d="strokes[palette]"
      transform="translate(.5 .9) rotate(-.8 51 29)"
      opacity=".34"
      stroke-width=".64"
    />
  </svg>
</template>
