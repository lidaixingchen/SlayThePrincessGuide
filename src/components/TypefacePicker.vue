<script setup lang="ts">
import { ref } from 'vue'
import type { Ref } from 'vue'
import { prefs } from '../state.ts'
import {
  hasLocalTypeface,
  installLocalTypeface,
  localTypefaceKinds,
  resetLocalTypeface,
  typefaceFile,
} from '../typography.ts'
import Glyph from './Glyph.vue'

const busy: Ref<boolean> = ref(false)
const failed: Ref<boolean> = ref(false)

function copy(zh: string, en: string): string {
  return prefs.lang === 'zh' ? zh : en
}

async function selectTypeface(event: Event): Promise<void> {
  const input: HTMLInputElement = event.currentTarget as HTMLInputElement
  const file: File | undefined = input.files?.[0]
  if (!file) return
  failed.value = false
  busy.value = true
  try {
    await installLocalTypeface(file)
  } catch {
    failed.value = true
  } finally {
    busy.value = false
    input.value = ''
  }
}
</script>

<template>
  <section class="typeface-picker" :aria-busy="busy">
    <h3>{{ copy('原版字体', 'Original typefaces') }}</h3>
    <p class="fine">
      {{
        copy(
          '从游戏目录选择字体，用于标题、菜单、选项和路线图。本次打开期间在浏览器内使用。',
          'Choose a game font for headings, menus, choices and the map. It stays in this tab until you close or reload it.',
        )
      }}
    </p>
    <code>game/gui/fonts/KelmscottRomanNF.ttf<br />game/gui/fonts/tl/chinese/KaiTi.ttf</code>
    <div class="file-actions">
      <label class="action file-pick">
        <Glyph name="archive" />{{ copy('选择字体', 'Choose font') }}
        <input
          data-typeface-input
          type="file"
          accept=".ttf"
          :disabled="busy"
          :aria-label="copy('选择字体', 'Choose font')"
          @change="selectTypeface"
        />
      </label>
    </div>
    <p v-if="busy" class="fine" role="status">{{ copy('正在加载字体', 'Loading font') }}</p>
    <p v-if="failed" class="fine" role="alert">
      {{ copy('请选择游戏目录中的字体文件。', 'Choose a font file from the game folder.') }}
    </p>
    <template v-for="kind in localTypefaceKinds" :key="kind">
      <p v-if="hasLocalTypeface(kind)" class="typeface-status" role="status">
        <span>{{ copy('正在使用', 'Using') }} {{ typefaceFile(kind) }}</span>
        <button
          class="small-link"
          :aria-label="copy('恢复默认字体', 'Restore default font') + ' · ' + typefaceFile(kind)"
          :disabled="busy"
          @click="resetLocalTypeface(kind)"
        >
          {{ copy('恢复默认字体', 'Restore default font') }}
        </button>
      </p>
    </template>
  </section>
</template>

<style scoped>
.typeface-picker {
  display: grid;
  gap: 8px;
  margin-block: 20px 0;
  padding-block-start: 17px;
  border-top: 1px solid var(--line);
}
.typeface-picker h3 {
  color: var(--red);
}
.typeface-picker .file-actions {
  margin: 0;
}
.typeface-status {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
}
</style>
