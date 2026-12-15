const icons = {
  up: <path d="m6 15 6-6 6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  back: <path d="M19 12H5m6-6-6 6 6 6" />,
  pen: (
    <>
      <path d="m16 3 5 5L8 21H3v-5L16 3Z" />
      <path d="m13 6 5 5M3 16l5 5" />
    </>
  ),
  microphone: (
    <>
      <rect x="9" y="2.5" width="6" height="12" rx="3" />
      <path d="M5 10v1.5a7 7 0 0 0 14 0V10m-7 8.5v3" />
    </>
  ),
  microphoneOff: (
    <>
      <path d="M9 10.5v1a3 3 0 0 0 5 2.2M9 5.5a3 3 0 0 1 6 0v4M5 10v1.5a7 7 0 0 0 11.6 5.3M19 11.5V10m-7 8.5v3M3 3l18 18" />
    </>
  ),
  eraser: (
    <>
      <path d="m7 21-4.3-4.3a2.4 2.4 0 0 1 0-3.4l9.6-9.6a2.4 2.4 0 0 1 3.4 0l4.6 4.6a2.4 2.4 0 0 1 0 3.4L11 21Z" />
      <path d="m5 11 8 8M7 21h15" />
    </>
  ),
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
