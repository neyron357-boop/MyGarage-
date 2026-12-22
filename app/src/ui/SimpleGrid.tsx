import { Box, getSpacing, type BoxProps, type ElementProps, type MantineSpacing } from '@mantine/core';
import { forwardRef, type CSSProperties } from 'react';

/*
 * Cells in columns of one width: Mantine's `SimpleGrid` without its `<style>` (v1.108, the speed audit). Mantine writes the columns of
 * each grid into a style element beside it, and a style element that comes or goes styles the whole app anew in Safari's engine — for
 * every screen, sheet and card with a grid in it, once as it opens and once as it closes. Here the columns are the element's own
 * variables and the breakpoints are the app's stylesheet (styles.css, `.cells`). The same props: take it from here, not from Mantine.
 */
type Columns = number | { base?: number; sm?: number; md?: number };

interface Props extends BoxProps, ElementProps<'div'> {
  cols: Columns;
  spacing?: MantineSpacing;
  verticalSpacing?: MantineSpacing;
}

export const SimpleGrid = forwardRef<HTMLDivElement, Props>(function SimpleGrid({ cols, spacing = 'md', verticalSpacing = spacing, className, style, ...rest }, ref) {
  const { base = 1, sm = base, md = sm } = typeof cols === 'number' ? { base: cols } : cols;
  const vars = { '--cells': base, '--cells-sm': sm, '--cells-md': md, '--cells-x': getSpacing(spacing), '--cells-y': getSpacing(verticalSpacing) } as CSSProperties;
  return <Box ref={ref} className={className ? `cells ${className}` : 'cells'} style={[vars, style]} {...rest} />;
});
