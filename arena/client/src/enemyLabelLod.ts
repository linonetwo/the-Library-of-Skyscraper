/** Keep ordinary guard silhouettes readable; health bars remain visible independently. */
export function enemyNameVisible(id: string, hovered: boolean, selectedId: string | undefined,
  aimedIds: ReadonlySet<string>): boolean {
  return hovered || id === selectedId || aimedIds.has(id);
}
