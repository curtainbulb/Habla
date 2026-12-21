export function GridPaper() {
  return (
    <svg class="grid-paper" aria-hidden="true" width="100%" height="100%">
      <defs>
        <pattern id="habla-grid" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M 24 0 L 0 0 0 24" fill="none" stroke-width="1" class="grid-line" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#habla-grid)" />
    </svg>
  );
}
