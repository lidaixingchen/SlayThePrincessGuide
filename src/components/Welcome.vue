<script setup lang="ts">
import { bi, t, setLanguage, prefs } from '../state.ts'
import { onMounted, ref } from 'vue'
import type { Ref } from 'vue'
import { modes } from '../domain/reading.ts'
import type { ReadingMode } from '../domain/reading.ts'
import { chooseReading, reading } from '../reading.ts'
import { readText as copy } from '../i18n/reading.ts'
import Glyph from './Glyph.vue'
const emit: (event: 'resume') => void = defineEmits<{ resume: [] }>()
const resume: Ref<HTMLButtonElement | null> = ref(null)
onMounted((): void => resume.value?.focus({ preventScroll: true }))
function enter(mode: ReadingMode): void {
  const returning: boolean = reading.chosen
  if (!returning || mode !== reading.mode) chooseReading(mode)
  if (returning) emit('resume')
}
</script>
<template>
  <main class="prologue" data-welcome>
    <div class="prologue-stage">
      <div class="prologue-scene" aria-hidden="true"><i></i></div>
      <nav class="opening-language" :aria-label="t('language')">
        <button lang="zh-CN" :aria-pressed="prefs.lang === 'zh'" @click="setLanguage('zh')">中文</button>
        <i aria-hidden="true"></i>
        <button lang="en" :aria-pressed="prefs.lang === 'en'" @click="setLanguage('en')">English</button>
      </nav>
      <article class="prologue-page">
        <div class="opening-title">
          <h1>{{ bi(copy.heading) }}</h1>
          <div class="opening-kicker">
            <span aria-hidden="true"></span>
            <template v-if="prefs.lang === 'en'">
              The Pristine Cut
              <Glyph name="diamond" :size="11" />
            </template>
            {{ bi(copy.edition) }}
            <span aria-hidden="true"></span>
          </div>
        </div>
        <h2 id="reading-question">{{ bi(copy.intro) }}</h2>
        <div class="opening-choices" role="group" aria-labelledby="reading-question">
          <button
            v-for="mode in modes"
            :key="mode"
            :data-reading-mode="mode"
            :aria-current="reading.chosen && mode === reading.mode ? 'true' : undefined"
            @click="enter(mode)"
          >
            <span class="opening-point" aria-hidden="true"><Glyph name="star" :size="20" /></span>
            <span class="opening-copy"
              ><strong>{{ bi(copy[mode]) }}</strong
              ><small>{{ bi(copy[`${mode}Detail`]) }}</small></span
            >
            <Glyph name="right" :size="17" />
          </button>
        </div>
        <button
          v-if="reading.chosen"
          ref="resume"
          class="opening-note"
          type="button"
          @click="emit('resume')"
        >
          <Glyph name="back" :size="15" />{{ bi(copy.returnGuide) }}
        </button>
        <p v-else class="opening-note"><Glyph name="eye" :size="15" />{{ bi(copy.later) }}</p>
      </article>
    </div>
  </main>
</template>
