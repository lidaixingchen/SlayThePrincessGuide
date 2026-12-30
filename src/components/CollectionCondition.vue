<script setup lang="ts">
import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import type { Pair } from '../domain/catalog.ts'
import type { EventStatus } from '../domain/map-events.ts'
import { eventStatusLabels } from '../i18n/album.ts'
import { bi, hasGameProgress } from '../state.ts'

interface Props {
  status: EventStatus
  condition?: Pair
}
type RecordedStatus = Exclude<EventStatus, 'unknown'> | undefined
const props: Readonly<Props> = defineProps<Props>()
const recorded: ComputedRef<RecordedStatus> = computed(
  (): RecordedStatus => (hasGameProgress.value && props.status !== 'unknown' ? props.status : undefined),
)
</script>

<template>
  <small v-if="condition" class="preview-action-condition" :data-action-condition="recorded">
    {{ bi(condition) }}<template v-if="recorded"> · {{ bi(eventStatusLabels[recorded]) }}</template>
  </small>
  <small v-else-if="recorded" :data-event-status="recorded">{{ bi(eventStatusLabels[recorded]) }}</small>
</template>
