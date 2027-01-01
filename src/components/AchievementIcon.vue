<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { achievements, visibleAward } from '../domain/catalog.ts'
import type { Achievement } from '../domain/catalog.ts'
import { achievementArtState } from '../domain/achievement-art.ts'
import type { AchievementArtState } from '../domain/achievement-art.ts'
import { solutionInScope } from '../domain/navigation.ts'
import { getAchievementArt } from '../media.ts'
import { reading } from '../reading.ts'
import { hasProgress, prefs } from '../state.ts'
import Glyph from './Glyph.vue'

type Size = 'small' | 'list' | 'detail'
const props: Readonly<{ id: string; size?: Size }> = defineProps<{ id: string; size?: Size }>()
const loaded: Ref<boolean> = ref(false)
const picture: Ref<HTMLImageElement | null> = ref(null)
const failed: Ref<boolean> = ref(false)
const collected: ComputedRef<boolean> = computed((): boolean => hasProgress('badges', props.id))
const visible: ComputedRef<boolean> = computed((): boolean => {
  const badge: Achievement | undefined = achievements.get(props.id)
  return !!badge && visibleAward(badge, prefs.level) && solutionInScope(props.id, prefs.level)
})
const state: ComputedRef<AchievementArtState | null> = computed((): AchievementArtState | null =>
  achievementArtState(reading.illustrated, visible.value, collected.value),
)
const url: ComputedRef<string | null> = computed((): string | null => {
  if (!state.value || (state.value === 'crown' && reading.mode !== 'full')) return null
  return getAchievementArt(props.id, state.value)
})

watch(
  url,
  (): void => {
    loaded.value = false
    failed.value = false
  },
  { flush: 'sync' },
)

function imageLoaded(event: Event): void {
  if (event.target === picture.value) loaded.value = true
}

function imageFailed(event: Event): void {
  if (event.target === picture.value) failed.value = true
}
</script>

<template>
  <component
    :is="size === 'detail' ? 'div' : 'span'"
    class="achievement-art"
    :class="'achievement-art--' + (size ?? 'list')"
  >
    <span
      class="achievement-art-frame"
      :class="{ 'achievement-crown': state === 'crown' }"
      aria-hidden="true"
    >
      <Glyph v-if="!loaded" :name="state === 'crown' ? 'crown' : 'achievements'" />
      <img
        v-if="url && !failed"
        :key="url"
        ref="picture"
        data-achievement-image
        :class="{ loaded }"
        :src="url"
        :loading="size === 'detail' ? 'eager' : 'lazy'"
        decoding="async"
        alt=""
        @load="imageLoaded"
        @error="imageFailed"
      />
    </span>
    <slot />
  </component>
</template>

<style scoped>
.achievement-art {
  --achievement-size: 2.25em;
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 0.5em;
}
.achievement-art--small {
  --achievement-size: 1.25em;
}
.achievement-art--detail {
  --achievement-size: 3em;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
}
.achievement-crown {
  background: var(--ink);
  color: var(--paper);
}
.achievement-art-frame {
  position: relative;
  display: inline-grid;
  place-items: center;
  width: var(--achievement-size);
  height: var(--achievement-size);
  flex: none;
}
.achievement-art-frame .icon {
  width: 70%;
  height: 70%;
}
.achievement-art-frame img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  opacity: 0;
}
.achievement-art-frame img.loaded {
  opacity: 1;
}
</style>
