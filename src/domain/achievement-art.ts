export const achievementIndexFile: string = 'guide-achievements.js'
export type AchievementArtState = 'crown' | 'original'
export interface AchievementArtIndex {
  crown: string | null
  icons: Record<string, string | null>
}

export function achievementArtState(
  illustrated: boolean,
  visible: boolean,
  collected: boolean,
): AchievementArtState | null {
  if (!illustrated || !visible) return null
  return collected ? 'original' : 'crown'
}
