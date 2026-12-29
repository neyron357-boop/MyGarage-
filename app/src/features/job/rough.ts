/** A rough sum as it is said (v1.134): whole dirhams, never fils — it is not a price. */
export const roughText = (fils: number) => `≈ ${Math.round(fils / 100).toLocaleString('en-US')}`;
