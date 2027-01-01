export function activatesRow(event: MouseEvent): boolean {
  // 键盘和辅助技术触发的点击可以直接打开，拖选文字时保留选区。
  if (event.detail === 0) return true
  const selection: Selection | null = window.getSelection()
  const row: EventTarget | null = event.currentTarget
  return !selection || selection.isCollapsed || !(row instanceof Node && row.contains(selection.anchorNode))
}
