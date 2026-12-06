// src/App.tsx
// Temporary starter screen. We will replace it with the real Home screen later.
export default function App() {
  return (
    <main className="app">
      {/* Small label above the title */}
      <p className="muted">December 2026</p>

      {/* App title */}
      <h1>Expense Tracker</h1>

      {/* A button only to prove that taps work on the phone */}
      <button className="primary" onClick={() => alert('It works')}>
        Test button
      </button>
    </main>
  );
}