<script setup lang="ts">
import { bi, t, setLanguage, prefs } from '../state.ts'
import { modes } from '../domain/reading.ts'
import { chooseReading } from '../reading.ts'
import { readText as copy } from '../i18n/reading.ts'
import Glyph from './Glyph.vue'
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
            <span></span>{{ prefs.lang === 'zh' ? 'Slay the Princess' : 'The Pristine Cut'
            }}<Glyph name="diamond" :size="11" />{{ bi(copy.edition) }}<span></span>
          </div>
        </div>
        <h2 id="reading-question">{{ bi(copy.intro) }}</h2>
        <div class="opening-choices" role="group" aria-labelledby="reading-question">
          <button v-for="mode in modes" :key="mode" :data-reading-mode="mode" @click="chooseReading(mode)">
            <span class="opening-point" aria-hidden="true"><Glyph name="star" :size="20" /></span>
            <span class="opening-copy"
              ><strong>{{ bi(copy[mode]) }}</strong
              ><small>{{ bi(copy[`${mode}Detail`]) }}</small></span
            >
            <Glyph name="right" :size="17" />
          </button>
        </div>
        <p class="opening-note"><Glyph name="eye" :size="15" />{{ bi(copy.later) }}</p>
      </article>
    </div>
  </main>
</template>
