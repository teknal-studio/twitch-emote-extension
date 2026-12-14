// Proof-only popup: replaced in Task 8.
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';

function Proof() {
  const [login, setLogin] = useState('');
  const [text, setText] = useState('');
  const [result, setResult] = useState('(nothing yet)');

  // Results come from storage, not the message reply: the popup is closed by
  // the Twitch login window before the reply arrives.
  useEffect(() => {
    const show = (value: unknown) => { if (value) setResult(JSON.stringify(value, null, 2)); };
    chrome.storage.session.get('proofResult').then((items) => show(items.proofResult));
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && changes.proofResult) show(changes.proofResult.newValue);
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  const call = (message: object) => {
    setResult('...');
    void chrome.runtime.sendMessage(message);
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
