<script setup lang="ts">
import { bi, openModal } from '../state.ts'
import { readText as copy } from '../i18n/reading.ts'
import { reading } from '../reading.ts'
import { scales } from '../domain/reading.ts'
import Glyph from './Glyph.vue'
const options: readonly ('illustrated' | 'clearType' | 'still')[] = ['illustrated', 'clearType', 'still']
</script>
<template>
  <section class="reader-body scrollable reading-panel">
    <h3 id="size-heading">{{ bi(copy.scale) }}</h3>
    <div role="group" aria-labelledby="size-heading" class="segmented">
      <button
        v-for="scale in scales"
        :key="scale"
        type="button"
        :data-size="scale"
        :aria-pressed="reading.scale === scale"
        @click="reading.scale = scale"
      >
        {{ bi(copy[scale]) }}
      </button>
    </div>
    <div class="reading-example">{{ bi(copy.sample) }}</div>
    <h3 id="appearance-heading">{{ bi(copy.appearance) }}</h3>
    <div role="group" aria-labelledby="appearance-heading">
      <label v-for="key in options" :key="key" class="preference"
        ><input type="checkbox" v-model="reading[key]" :data-option="key" />{{ bi(copy[key]) }}</label
      >
    </div>
    <button type="button" class="small-link reading-media" @click="openModal('art')">
      {{ bi(copy.tools) }}<Glyph name="right" />
    </button>
  </section>
</template>
