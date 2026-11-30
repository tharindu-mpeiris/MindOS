'use client';

import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const iconButtonVariants = cva(
  'relative inline-flex shrink-0 items-center justify-center rounded-lg transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-40 active:scale-95 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        ghost: 'text-muted-foreground hover:bg-white/8 hover:text-foreground',
        solid: 'bg-primary text-primary-foreground hover:bg-primary/90',
        subtle: 'bg-white/5 text-foreground hover:bg-white/10',
        danger:
          'text-muted-foreground hover:bg-destructive/15 hover:text-destructive',
      },
      size: {
        sm: 'h-8 w-8 [&_svg]:h-4 [&_svg]:w-4',
        md: 'h-10 w-10 [&_svg]:h-[18px] [&_svg]:w-[18px]',
        lg: 'h-11 w-11 [&_svg]:h-5 [&_svg]:w-5',
      },
      active: {
        true: 'bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary',
        false: '',
      },
    },
    defaultVariants: { variant: 'ghost', size: 'md', active: false },
  },
);

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>,
    VariantProps<typeof iconButtonVariants> {
  /** Required: the button renders an icon only, so this is its accessible name. */
  label: string;
  icon: React.ReactNode;
}

/**
 * Icon-only action. Pair with <Tooltip label={…}> for the visible hint —
 * `label` here is what assistive tech announces, so the two should match.
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ className, variant, size, active, label, icon, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      className={cn(iconButtonVariants({ variant, size, active }), className)}
      {...props}
    >
      {icon}
    </button>
  ),
);
IconButton.displayName = 'IconButton';
