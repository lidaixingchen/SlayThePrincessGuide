import type { Pair } from '../domain/catalog.ts'

export const mapToolsText: Readonly<
  Record<
    | 'navigation'
    | 'views'
    | 'tracking'
    | 'resume'
    | 'target'
    | 'nextBranch'
    | 'more'
    | 'source'
    | 'clearSelection'
    | 'worldOverview'
    | 'routeOverview'
    | 'legendOverview'
    | 'restoreView'
    | 'routeStops'
    | 'routeFork'
    | 'routeSave'
    | 'visibleStops',
    Pair
  >
> = {
  navigation: ['地图导航', 'Map navigation'],
  views: ['地图视角', 'Map views'],
  tracking: ['追踪中', 'Tracking'],
  resume: ['回到跟随位置', 'Back to current step'],
  target: ['定位目标', 'Locate target'],
  nextBranch: ['下一分岔', 'Next fork'],
  more: ['更多地图操作', 'More map actions'],
  source: ['返回来源列表', 'Return to source list'],
  clearSelection: ['取消路线选择', 'Clear route selection'],
  worldOverview: ['全图总览', 'World overview'],
  routeOverview: ['路线总览', 'Route overview'],
  legendOverview: ['看全图例', 'Fit map legend'],
  restoreView: ['恢复查看视角', 'Restore previous view'],
  routeStops: ['路线站点', 'Route stops'],
  routeFork: ['分岔', 'Fork'],
  routeSave: ['建议存档', 'Save here'],
  visibleStops: ['当前阅读范围内暂无路线站点。', 'There are no route stops in your current reading scope.'],
}
