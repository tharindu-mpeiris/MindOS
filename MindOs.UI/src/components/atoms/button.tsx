import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/**
 * The button recipe, carried over from the previous client unchanged.
 *
 * Variants rather than per-call class strings: the same six treatments appeared
 * across the HUD, and defining them here is what keeps a secondary button in
 * one panel identical to a secondary button in another.
 */
const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg',
    'text-sm font-medium transition-all duration-150',
    'focus-visible:outline-none',
    'disabled:pointer-events-none disabled:opacity-40',
    // A press that moves is a press the user can feel.
    'active:scale-[0.98]',
  ],
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-glass-sm hover:bg-primary/90',
        secondary: 'bg-surface-3 text-foreground hover:bg-surface-3/70',
        ghost: 'text-muted-foreground hover:bg-white/5 hover:text-foreground',
        outline:
          'border border-border bg-transparent text-foreground hover:border-white/20 hover:bg-white/5',
        destructive: 'bg-destructive text-white hover:bg-destructive/90',
        subtle: 'bg-white/5 text-foreground hover:bg-white/10',
      },
      size: {
        default: 'h-10 px-4',
        sm: 'h-8 rounded-md px-3 text-xs',
        lg: 'h-12 rounded-xl px-6',
        icon: 'h-10 w-10',
        'icon-sm': 'h-8 w-8 rounded-md',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return (
    // Defaults to type="button": an untyped button inside a form submits it,
    // which is almost never what a HUD control means.
    <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  );
}
