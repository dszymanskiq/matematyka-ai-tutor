import AuthPanel from "./auth-panel";

export default function Home() {
  return (
    <main>
      <h1>matematyka.ai</h1>
      <p>An AI math tutor with an interactive whiteboard.</p>
      <AuthPanel />
      <a href="/api/health">Check API and tutor service status</a>
    </main>
  );
}
