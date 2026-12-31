import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { Card, CardContent } from '@/components/ui/card';
import { glassOverlaySurfaceClasses } from '@/lib/surfaces';
import '@/styles/index.css';

const params = new URLSearchParams(location.search);
const root = document.documentElement;
const mode = params.get('mode') === 'dark' ? 'dark' : 'light';
root.dataset.mode = mode;
root.classList.toggle('dark', mode === 'dark');
root.style.setProperty('--glass-opacity', params.get('opacity') === '80' ? '80%' : '30%');

function Label({ name }: { name: string }) {
  return (
    <CardContent>
      <span data-label={name}>Card content</span>
    </CardContent>
  );
}

function Overlay({ name }: { name: string }) {
  return (
    <aside data-overlay={name} className={glassOverlaySurfaceClasses}>
      Overlay
    </aside>
  );
}

createRoot(document.getElementById('root')!).render(
  <>
    <Card data-case="single">
      <Label name="single" />
    </Card>
    <Card data-case="outer">
      <Label name="outer" />
      <Card data-case="child">
        <Label name="child" />
      </Card>
      <CardContent>
        <section>
          <Card data-case="wrapped">
            <Label name="wrapped" />
            <CardContent>
              <Card data-case="deep">
                <Label name="deep" />
              </Card>
            </CardContent>
          </Card>
        </section>
      </CardContent>
      <Overlay name="nested" />
      {createPortal(<Overlay name="portal" />, document.body)}
    </Card>
  </>,
);
