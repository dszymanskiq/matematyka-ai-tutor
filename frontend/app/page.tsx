import AuthPanel from "./auth-panel";
import styles from "./home.module.css";

export default function Home() {
  return (
    <main className={styles.home}>
      <div className={styles.content}>
        <header className={styles.intro}>
          <h1>AI Tutor</h1>
          <p>
            Talk through a topic you choose and take notes on the whiteboard.
          </p>
        </header>
        <AuthPanel />
      </div>
    </main>
  );
}
