import AuthPanel from "./auth-panel";
import styles from "./home.module.css";

export default function Home() {
  return (
    <main className={styles.home}>
      <div className={styles.content}>
        <header className={styles.intro}>
          <h1>AI Tutor</h1>
          <p>Practice math on an interactive whiteboard.</p>
        </header>
        <AuthPanel />
      </div>
    </main>
  );
}
