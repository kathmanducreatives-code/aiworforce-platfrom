import type { Config } from "tailwindcss";

export default {
	darkMode: ["class"],
	content: [
		"./pages/**/*.{ts,tsx}",
		"./components/**/*.{ts,tsx}",
		"./app/**/*.{ts,tsx}",
		"./src/**/*.{ts,tsx}",
	],
	prefix: "",
	theme: {
		container: {
			center: true,
			padding: '2rem',
			screens: {
				'2xl': '1400px'
			}
		},
		extend: {
			colors: {
				/* — Selective emerald (Obsidian Platinum): Tailwind's emerald scale retuned around
				   #3AC6A0 so the accent that remains (status dots, verified marks, small icons) reads
				   calm and consistent instead of saturated neon. — */
				emerald: {
					50: '#effaf6', 100: '#d7f3ea', 200: '#b0e6d5', 300: '#86d8bf', 400: '#5fd3b0',
					500: '#3ac6a0', 600: '#36a586', 700: '#2b836b', 800: '#246856', 900: '#1d5246', 950: '#0f2e27',
				},
				/* — Semantic status tones (Intelligence Chat UI-2): the six Status tones as utilities, so cards
				   say positive / attention / negative / info instead of picking a Tailwind hue. Same values as
				   --ag-positive / --ag-attention / --ag-negative / --ag-info in agentory-foundation.css. — */
				tone: { pos: '#3ac6a0', attn: '#d9a95b', neg: '#d9786e', info: '#7c9fd9' },
				/* — Deep Space layers — */
				'space-0': '#000000',
				'space-1': '#050505',
				'space-2': '#0A0A0A',
				'space-3': '#101010',
				'space-4': '#161616',
				'space-5': '#1F1F1F',
				/* — Ink hierarchy — */
				'ink-primary': '#EDEDED',
				'ink-secondary': '#9CA3AF',
				'ink-muted': '#6B7280',
				'ink-faint': '#3F3F46',
				/* — Hairlines — */
				hairline: 'rgba(255, 255, 255, 0.06)',
				'hairline-strong': 'rgba(255, 255, 255, 0.10)',
				'edge-emerald': 'rgba(255, 255, 255, 0.14)',
				/* — Emerald system — */
				'emerald-deep': '#2f9c7d',
				'emerald-core': '#3ac6a0',
				'emerald-glow-color': '#5fd3b0',
				'emerald-ambient': 'rgba(58, 198, 160, 0.06)',
				'emerald-focus': 'rgba(58, 198, 160, 0.22)',

				/* — Legacy aliases — kept so unmigrated components don't break — */
				border: 'rgba(255, 255, 255, 0.06)',
				'border-subtle': 'rgba(255, 255, 255, 0.06)',
				'border-accent': 'rgba(255, 255, 255, 0.14)',
				'layer-0': '#08090A',
				'layer-1': '#090A0C',
				'layer-2': '#111317',
				'layer-3': 'rgba(255, 255, 255, 0.04)',
				'border-hairline': 'rgba(255, 255, 255, 0.06)',
				'border-soft': 'rgba(255, 255, 255, 0.10)',
				'border-active': 'rgba(255, 255, 255, 0.18)',
				input: 'hsl(var(--input))',
				ring: 'hsl(var(--ring))',
				/* Obsidian Platinum (2026-12-13): neutral surfaces; `primary` is platinum (the
				   primary action colour), not emerald. Emerald lives in the `emerald` scale above.
				/* Map shadcn semantic names to Deep Space layers (kept as literals
				   so light-theme HSL vars still drive the actual painted color via
				   hsl(var(--background)) in body styles — these literals are the
				   dark-mode fallback for components that opt out of vars). */
				background: '#090A0C',
				foreground: '#F1F2F4',
				'text-tertiary': '#858B96', /* = --ag-fg-3, 5.4:1 */
				'surface-elevated': '#181B1F',
				'surface-hover': '#20242A',
				primary: {
					'100': 'rgba(255, 255, 255, 0.06)',
					'200': 'rgba(255, 255, 255, 0.12)',
					DEFAULT: '#E9EBEF',
					foreground: '#090A0C',
					light: '#FFFFFF',
					dark: '#D9DCDF'
				},
				secondary: {
					DEFAULT: '#1B1E22',
					foreground: '#F1F2F4'
				},
				accent: {
					DEFAULT: '#20242A',
					foreground: '#F1F2F4',
					secondary: 'rgba(255, 255, 255, 0.05)'
				},
				destructive: {
					DEFAULT: '#D9786E',
					foreground: '#FFFFFF'
				},
				muted: {
					DEFAULT: '#181B1F',
					foreground: '#B0B5BE'
				},
				popover: {
					DEFAULT: '#181B1F',
					foreground: '#F1F2F4'
				},
				card: {
					DEFAULT: '#111317',
					foreground: '#F1F2F4'
				},
				sidebar: {
					DEFAULT: 'hsl(var(--sidebar-background))',
					foreground: 'hsl(var(--sidebar-foreground))',
					primary: 'hsl(var(--sidebar-primary))',
					'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
					accent: 'hsl(var(--sidebar-accent))',
					'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
					border: 'hsl(var(--sidebar-border))',
					ring: 'hsl(var(--sidebar-ring))'
				},
				success: 'hsl(var(--success))',
				warning: 'hsl(var(--warning))',
				error: 'hsl(var(--error))',
				info: 'hsl(var(--info))',
				gray: {
					'50': 'hsl(var(--gray-50))',
					'100': 'hsl(var(--gray-100))',
					'200': 'hsl(var(--gray-200))',
					'300': 'hsl(var(--gray-300))',
					'400': 'hsl(var(--gray-400))',
					'500': 'hsl(var(--gray-500))',
					'600': 'hsl(var(--gray-600))',
					'700': 'hsl(var(--gray-700))',
					'800': 'hsl(var(--gray-800))',
					'900': 'hsl(var(--gray-900))'
				}
			},
			backgroundImage: {
				'gradient-primary': 'var(--gradient-primary)',
				'gradient-hero': 'var(--gradient-hero)',
				'gradient-subtle': 'var(--gradient-subtle)',
				'gradient-indigo-purple': 'var(--gradient-indigo-purple)',
				'gradient-mesh': 'var(--gradient-mesh)',
				'gradient-shimmer': 'var(--gradient-shimmer)'
			},
			boxShadow: {
				xs: 'none',
				sm: 'none',
				md: 'none',
				lg: 'none',
				xl: 'none',
				'2xl': 'none',
				'2xs': 'none',
				/* Deep Space elevation */
				ambient: '0 1px 2px rgba(0, 0, 0, 0.4)',
				elevated: '0 8px 24px -6px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.06)',
				floating: '0 24px 64px -16px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.06)',
				/* Emerald glow system — restrained */
				'emerald-soft': '0 1px 2px rgba(0, 0, 0, 0.3)',
				'emerald-focus': '0 0 0 3px rgba(58, 198, 160, 0.18)',
				/* Legacy aliases — keep existing classnames working */
				primary: '0 1px 2px rgba(0, 0, 0, 0.35)',
				'primary-lg': '0 10px 28px -16px rgba(0, 0, 0, 0.6)',
				glow: '0 0 20px rgba(255, 255, 255, 0.04)',
				'emerald-glow': '0 1px 2px rgba(0, 0, 0, 0.3)'
			},
			transitionTimingFunction: {
				smooth: 'var(--transition-smooth)'
			},
			borderRadius: {
				lg: 'var(--radius)',
				md: 'calc(var(--radius) - 2px)',
				sm: 'calc(var(--radius) - 4px)',
				control: 'var(--radius-control)',
				card: 'var(--radius-card)',
				panel: 'var(--radius-panel)',
				dock: 'var(--radius-dock)'
			},
			fontSize: {
				micro: ['12px', { lineHeight: '1.4' }],
				'xs-plus': ['13px', { lineHeight: '1.45' }],
				'sm-plus': ['14.5px', { lineHeight: '1.5' }],
				'base-plus': ['15.5px', { lineHeight: '1.55' }],
				md: ['17px', { lineHeight: '1.45' }],
				'lg-plus': ['20px', { lineHeight: '1.4' }],
				xxl: ['28px', { lineHeight: '1.2' }],
				page: ['36px', { lineHeight: '1.15', letterSpacing: '-0.02em' }]
			},
			keyframes: {
				'accordion-down': {
					from: {
						height: '0',
						opacity: '0'
					},
					to: {
						height: 'var(--radix-accordion-content-height)',
						opacity: '1'
					}
				},
				'accordion-up': {
					from: {
						height: 'var(--radix-accordion-content-height)',
						opacity: '1'
					},
					to: {
						height: '0',
						opacity: '0'
					}
				},
				'fade-in': {
					'0%': {
						opacity: '0',
						transform: 'translateY(20px)'
					},
					'100%': {
						opacity: '1',
						transform: 'translateY(0)'
					}
				},
				'fade-in-up': {
					'0%': {
						opacity: '0',
						transform: 'translateY(30px)'
					},
					'100%': {
						opacity: '1',
						transform: 'translateY(0)'
					}
				},
				'fade-in-down': {
					'0%': {
						opacity: '0',
						transform: 'translateY(-20px)'
					},
					'100%': {
						opacity: '1',
						transform: 'translateY(0)'
					}
				},
				'fade-in-left': {
					'0%': {
						opacity: '0',
						transform: 'translateX(-30px)'
					},
					'100%': {
						opacity: '1',
						transform: 'translateX(0)'
					}
				},
				'fade-in-right': {
					'0%': {
						opacity: '0',
						transform: 'translateX(30px)'
					},
					'100%': {
						opacity: '1',
						transform: 'translateX(0)'
					}
				},
				'scale-in': {
					'0%': {
						transform: 'scale(0.8)',
						opacity: '0'
					},
					'100%': {
						transform: 'scale(1)',
						opacity: '1'
					}
				},
				'scale-out': {
					'0%': {
						transform: 'scale(1)',
						opacity: '1'
					},
					'100%': {
						transform: 'scale(0.95)',
						opacity: '0'
					}
				},
				'slide-up': {
					'0%': {
						transform: 'translateY(100%)',
						opacity: '0'
					},
					'100%': {
						transform: 'translateY(0)',
						opacity: '1'
					}
				},
				'slide-down': {
					'0%': {
						transform: 'translateY(-100%)',
						opacity: '0'
					},
					'100%': {
						transform: 'translateY(0)',
						opacity: '1'
					}
				},
				gradient: {
					'0%, 100%': {
						'background-position': '0% 50%'
					},
					'50%': {
						'background-position': '100% 50%'
					}
				},
				float: {
					'0%, 100%': {
						transform: 'translateY(0px)'
					},
					'50%': {
						transform: 'translateY(-10px)'
					}
				},
				'pulse-glow': {
					'0%, 100%': {
						boxShadow: '0 0 12px hsl(var(--primary) / 0.15)'
					},
					'50%': {
						boxShadow: '0 0 18px hsl(var(--primary) / 0.2)'
					}
				},
				shimmer: {
					'0%': {
						transform: 'translateX(-100%)'
					},
					'100%': {
						transform: 'translateX(100%)'
					}
				},
				'bounce-soft': {
					'0%, 100%': {
						transform: 'translateY(-5%)'
					},
					'50%': {
						transform: 'translateY(0)'
					}
				},
				wiggle: {
					'0%, 100%': {
						transform: 'rotate(-1deg)'
					},
					'50%': {
						transform: 'rotate(1deg)'
					}
				},
				'intelligence-pulse': {
					'0%, 100%': {
						boxShadow: '0 0 15px rgba(168, 85, 247, 0.3), 0 0 30px rgba(168, 85, 247, 0.1)'
					},
					'50%': {
						boxShadow: '0 0 25px rgba(168, 85, 247, 0.5), 0 0 40px rgba(168, 85, 247, 0.2)'
					}
				},
				'verified-check': {
					'0%': {
						transform: 'scale(0)',
						opacity: '0'
					},
					'50%': {
						transform: 'scale(1.2)'
					},
					'100%': {
						transform: 'scale(1)',
						opacity: '1'
					}
				}
			},
			animation: {
				'accordion-down': 'accordion-down 0.3s cubic-bezier(0.87, 0, 0.13, 1)',
				'accordion-up': 'accordion-up 0.3s cubic-bezier(0.87, 0, 0.13, 1)',
				'fade-in': 'fade-in 0.6s cubic-bezier(0.16, 1, 0.3, 1)',
				'fade-in-up': 'fade-in-up 0.6s cubic-bezier(0.16, 1, 0.3, 1)',
				'fade-in-down': 'fade-in-down 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
				'fade-in-left': 'fade-in-left 0.5s cubic-bezier(0.16, 1, 0.3, 1)',
				'fade-in-right': 'fade-in-right 0.5s cubic-bezier(0.16, 1, 0.3, 1)',
				'scale-in': 'scale-in 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
				'scale-out': 'scale-out 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
				'slide-up': 'slide-up 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
				'slide-down': 'slide-down 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
				gradient: 'gradient 6s ease infinite',
				'gradient-slow': 'gradient 8s ease infinite',
				float: 'float 6s ease-in-out infinite',
				'pulse-glow': 'pulse-glow 4s ease-in-out infinite',
				shimmer: 'shimmer 2s ease-in-out infinite',
				'bounce-soft': 'bounce-soft 2s ease-in-out infinite',
				wiggle: 'wiggle 1s ease-in-out infinite',
				'shimmer-sweep': 'shimmer-sweep 2s infinite',
				'glow-pulse-teal': 'glow-pulse-teal 2s ease-in-out infinite',
				tilt: 'tilt 0.5s ease-in-out',
				'magnetic-hover': 'magnetic-hover 0.8s ease-in-out',
				ripple: 'ripple 0.6s ease-out',
				'bounce-in': 'bounce-in 2s ease-in-out infinite',
				'slide-fade-up': 'slide-fade-up 0.6s cubic-bezier(0.16, 1, 0.3, 1)',
				'scale-pulse': 'scale-pulse 2s ease-in-out infinite',
				'intelligence-pulse': 'intelligence-pulse 2s ease-in-out infinite',
				'verified-check': 'verified-check 0.4s ease-out'
			},
			backgroundSize: {
				'300%': '300%'
			},
			fontFamily: {
				geist: ['Geist', 'ui-sans-serif', 'system-ui', 'sans-serif'],
				'geist-mono': ['"Geist Mono"', 'ui-monospace', 'monospace'],
				sans: [
					'Geist',
					'ui-sans-serif',
					'system-ui',
					'sans-serif'
				],
				serif: [
					'"Instrument Serif"',
					'ui-serif',
					'Georgia',
					'serif'
				],
				mono: [
					'"Geist Mono"',
					'ui-monospace',
					'monospace'
				]
			}
		}
	},
	plugins: [require("tailwindcss-animate")],
} satisfies Config;