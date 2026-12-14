import { render } from 'preact';
import { App } from './App';
// TEKNAL STUDIO brand fonts, bundled with the extension (both SIL Open Font License).
import '@fontsource/chakra-petch/latin-500.css';
import '@fontsource/chakra-petch/latin-600.css';
import '@fontsource/atkinson-hyperlegible-next/latin-400.css';
import '@fontsource/atkinson-hyperlegible-next/latin-600.css';
import './styles.css';

render(<App />, document.getElementById('app')!);
