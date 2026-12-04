<script lang="ts">
  // The table card's stage: curtains, the stage lip and the GM as a star in the three seat colours.
  // It draws no seat per player (the footer counts them); the label still says how many are taken.
  import { m } from '#lib/paraglide/messages.js';

  interface Props {
    capacity: number;
    seatsLeft: number;
    size?: number;
    label?: string;
    class?: string;
  }

  let { capacity = 5, seatsLeft = 0, size = 64, label, class: className = '' }: Props = $props();

  const players = $derived(Math.max(1, capacity));
  const occupied = $derived(Math.max(0, players - Math.max(0, seatsLeft)));

  // A gradient's id must be unique in the document; a page shows several cards.
  const gradient = $props.id();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 100 100"
  role="img"
  aria-label={label ?? m.dash_seats_taken({ taken: occupied, capacity: players })}
  class="shrink-0 {className}"
  data-stage
>
  <defs>
    <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" data-stop="1" />
      <stop offset="0.5" data-stop="2" />
      <stop offset="1" data-stop="3" />
    </linearGradient>
  </defs>
  <!-- The opening, the two drapes and the stage lip. -->
  <path d="M12 10H88V80H12Z" class="fill-surface-950/25" />
  <path d="M12 10H32C27 34 29 60 36 80H12Z" class="fill-surface-950/40" />
  <path d="M88 10H68C73 34 71 60 64 80H88Z" class="fill-surface-950/40" />
  <path d="M6 80H94V90H6Z" class="fill-surface-950/50" />
  <path
    d="M50 30L55.3 42.7L69 43.8L58.6 52.8L61.8 66.2L50 59L38.2 66.2L41.4 52.8L31 43.8L44.7 42.7Z"
    fill="url(#{gradient})"
    class="stroke-surface-950"
    stroke-width="1"
    vector-effect="non-scaling-stroke"
    stroke-linejoin="round"
    data-gm-star
  />
</svg>

<style>
  /* The GM's gradient: the three seat colours, set here because the CSP blocks inline styles. */
  [data-stop='1'] {
    stop-color: var(--color-success-500);
  }
  [data-stop='2'] {
    stop-color: var(--color-tertiary-400);
  }
  [data-stop='3'] {
    stop-color: var(--color-secondary-300);
  }
</style>
