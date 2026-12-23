/** A page of its own to try this style on. `?still` skips the opening. */
import { mount } from './index.ts';

const options = new URLSearchParams(location.search);
const { map } = mount(document.querySelector<HTMLElement>('#frame')!, { still: options.has('still') });
Object.assign(window, { map });
