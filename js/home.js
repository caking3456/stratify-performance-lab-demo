/* Stratify Performance Lab · home page */

// Fill these in to open paid options. Until contactUrl is set, paid buttons
// stay hidden and the note "Paid options open soon" shows instead.
const OFFER = {
  contactUrl: 'mailto:chris.king@stratify-performance.com',   // swap for a booking page later
  prices: {
    review: '$99 one time',
    coaching: '$299 a month · 3-month start',
    inperson: '$195 per session'
  },
  photo: 'assets/chris.jpg'
};

const PATTERNS = {
  fade: {
    looks: 'Your first reps reach full depth. The last few stop higher.',
    why: 'Tired legs cut range first. Training the end of the set builds strength you can use when you are tired.',
    drill: 'Tempo squat: 3 seconds down, 5 reps, and stop the set before the fade starts.',
    camera: 'Depth per rep, filmed from the side.'
  },
  cave: {
    looks: 'As you stand up, your knees drift in toward each other.',
    why: 'It often shows up when the hips tire or the ankles are stiff, and it shifts load onto the inside of the knee.',
    drill: 'Banded squat: a light loop above the knees, 2 sets of 10, pressing gently out against it.',
    camera: 'Knee position against the ankles. A front view shows it best.'
  },
  short: {
    looks: 'Your elbows stop bending before 90 degrees at the bottom.',
    why: 'Short reps feel easier and build less strength through the range you use when you push or catch yourself.',
    drill: 'Incline push-up to a bench: 3 seconds down, chest to the edge, 2 sets of 8.',
    camera: 'Elbow angle at the bottom of each rep, filmed from the side.'
  }
};

function selectPattern(btn) {
  const p = PATTERNS[btn.dataset.pattern];
  if (!p) return;
  document.querySelectorAll('.pattern').forEach(b => {
    const on = b === btn;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  document.getElementById('pLooks').textContent = p.looks;
  document.getElementById('pWhy').textContent = p.why;
  document.getElementById('pDrill').textContent = p.drill;
  document.getElementById('pCamera').textContent = p.camera;
}

function applyOffer() {
  const open = !!OFFER.contactUrl;
  document.querySelectorAll('[data-price]').forEach(el => {
    const price = OFFER.prices[el.dataset.price] || '';
    const parts = [price, el.dataset.suffix || ''].filter(Boolean);
    el.textContent = parts.join(' · ');
  });
  document.querySelectorAll('[data-contact]').forEach(a => {
    if (!open) return;
    let url = OFFER.contactUrl;
    if (url.startsWith('mailto:') && a.dataset.subject) {
      url += '?subject=' + encodeURIComponent(a.dataset.subject);
    }
    a.href = url;
    a.hidden = false;
  });
  const note = document.getElementById('offerNote');
  if (note) note.hidden = open;
  const line = document.getElementById('contactLine');
  if (line) line.hidden = !open;

  if (OFFER.photo) {
    const box = document.getElementById('aboutPhoto');
    if (box) {
      box.innerHTML = '';
      const img = document.createElement('img');
      img.src = OFFER.photo;
      img.alt = 'Dr. Chris King, PT, DPT';
      img.className = 'photo-img';
      img.width = 640;
      img.height = 800;
      img.loading = 'lazy';
      img.decoding = 'async';
      box.appendChild(img);
      box.removeAttribute('aria-hidden');
    }
  }
}

document.querySelectorAll('.pattern').forEach(btn => {
  btn.addEventListener('click', () => selectPattern(btn));
});
applyOffer();

// The hero clip loops muted. With reduced motion on, it stays on its still frame with play controls.
const heroVideo = document.getElementById('heroVideo');
if (heroVideo && window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) {
  heroVideo.removeAttribute('autoplay');
  heroVideo.pause();
  heroVideo.controls = true;
}
