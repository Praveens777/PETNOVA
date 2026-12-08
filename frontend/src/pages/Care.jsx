import { useState } from 'react';
import { Link } from 'react-router-dom';

const GUIDES = [
  { id: 'missing', title: 'What to do when a pet goes missing', points: [
    'Search the immediate area first, many pets hide within a few hundred metres. Check under cars, in drains, stairwells and sheds.',
    'Post a PetNova lost report straight away with clear photos and a landmark. Share it on WhatsApp and local community groups.',
    'Tell neighbours, security guards, delivery staff, nearby vets and shelters. Put up flyers with a phone number and photo.',
    'Keep a worn item with your scent outside, and a bowl of food and water. Cats often return at night, so check after dark.',
    'Do not give up after a few days. Pets are regularly reunited weeks later.'] },
  { id: 'prevention', title: 'Missing-pet prevention', points: [
    'Fit a secure collar with a PetNova QR tag and a phone number, and consider a microchip.',
    'Check gates, balcony nets, windows and fences. Many escapes happen during deliveries and visitors.',
    'Keep dogs leashed outside fenced areas. Be extra careful during fireworks, thunder and festivals.',
    'Keep recent, clear photos of your pet from several angles.'] },
  { id: 'adoption', title: 'Pet adoption', points: [
    'Consider adopting an Indie dog or cat from a registered shelter or rescue instead of buying.',
    'Ask about vaccination, sterilisation and behaviour history before committing.',
    'Plan for 10–15 years of food, vet visits and time. Prepare your home before bringing a pet home.'] },
  { id: 'vaccination', title: 'Vaccination awareness', points: [
    'Dogs and cats need core vaccines and a yearly anti-rabies booster. Ask your vet for a schedule suited to your pet’s age.',
    'Keep a vaccination card and carry a copy when travelling or boarding.',
    'Regular deworming and tick control matter as much as vaccines.'] },
  { id: 'ownership', title: 'Responsible pet ownership', points: [
    'Register and sterilise your pet where required, and clean up after walks.',
    'Provide daily exercise, fresh water, a balanced diet and annual health checks.',
    'Never abandon a pet. If circumstances change, rehome through a shelter or rescue.'] },
  { id: 'care', title: 'Basic pet care', points: [
    'Feed species-appropriate food. Never give chocolate, grapes, onions, xylitol or cooked bones.',
    'Keep pets cool in summer, never leave them in a parked car, and provide shade and water.',
    'Brush, bathe and trim nails regularly, and watch for changes in appetite or behaviour.'] },
  { id: 'rescue', title: 'Helping injured or stray animals', points: [
    'Keep yourself safe. Frightened or injured animals may bite, so approach calmly or wait for experts.',
    'Contact a verified rescue partner from the PetNova directory and file an emergency report with the location.',
    'Offer water, keep the animal calm and warm, and avoid giving medicines or human food.'] },
];

export default function Care() {
  const [open, setOpen] = useState('missing');
  return (
    <div className="mx-auto max-w-4xl px-4 py-12">
      <h1 className="text-4xl font-extrabold">Pet Care & Safety</h1>
      <p className="mt-2 text-cocoa-soft">General guidance only. For medical concerns, always consult a qualified veterinarian.</p>
      <div className="mt-8 space-y-3">
        {GUIDES.map((g) => (
          <section key={g.id} className="card !p-0 overflow-hidden">
            <button onClick={() => setOpen(open === g.id ? '' : g.id)} className="flex w-full items-center justify-between p-5 text-left text-xl font-extrabold" aria-expanded={open === g.id}>{g.title}<span className="text-nova">{open === g.id ? '−' : '+'}</span></button>
            {open === g.id && <ul className="list-disc space-y-2 px-10 pb-6 text-cocoa-soft">{g.points.map((p) => <li key={p}>{p}</li>)}</ul>}
          </section>
        ))}
      </div>
      <div className="mt-8 flex gap-3"><Link to="/report/lost" className="btn-primary">Report lost pet</Link><Link to="/dashboard?tab=qr" className="btn-ghost">Get a QR tag</Link></div>
    </div>
  );
}
