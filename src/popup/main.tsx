// Proof-only popup: replaced in Task 8.
import { render } from 'preact';
import { useState } from 'preact/hooks';

function Proof() {
  const [login, setLogin] = useState('');
  const [text, setText] = useState('');
  const [result, setResult] = useState('(nothing yet)');

  const call = async (message: object) => {
    setResult('...');
    const response = await chrome.runtime.sendMessage(message);
    setResult(JSON.stringify(response, null, 2));
  };

  return (
    <div>
      <button onClick={() => call({ type: 'proof/login' })}>Log in</button>
      <input placeholder="channel login" value={login} onInput={(e) => setLogin(e.currentTarget.value)} />
      <input placeholder="message text" value={text} onInput={(e) => setText(e.currentTarget.value)} />
      <button onClick={() => call({ type: 'proof/send', login, text })}>Send</button>
      <pre>{result}</pre>
    </div>
  );
}

render(<Proof />, document.getElementById('app')!);
