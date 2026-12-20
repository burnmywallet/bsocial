
/** A story's background is a CSS colour or gradient; a name that is neither would
 *  paint the stage black, so it falls back to the brand wash. */
export function storyBackground(value: string | null | undefined, accent?: string | null): string {
  const candidate = value ?? accent ?? null;
  if (candidate && /^(#|rgb|hsl|oklch|linear-gradient|radial-gradient|conic-gradient)/i.test(candidate.trim())) {
    return candidate;
  }
  return 'var(--gradient)';
}
