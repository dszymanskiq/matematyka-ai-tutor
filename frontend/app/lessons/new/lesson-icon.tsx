const icons = {
  back: <path d="M19 12H5m6-6-6 6 6 6" />,
  pen: (
    <>
      <path d="m16 3 5 5L8 21H3v-5L16 3Z" />
      <path d="m13 6 5 5M3 16l5 5" />
    </>
  ),
  eraser: (
    <>
      <path d="m7 21-4.3-4.3a2.4 2.4 0 0 1 0-3.4l9.6-9.6a2.4 2.4 0 0 1 3.4 0l4.6 4.6a2.4 2.4 0 0 1 0 3.4L11 21Z" />
      <path d="m5 11 8 8M7 21h15" />
    </>
  ),
  undo: <path d="M3 10h11a7 7 0 0 1 7 7v2M8 5l-5 5 5 5" />,
};

export default function LessonIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {icons[name]}
    </svg>
  );
}
