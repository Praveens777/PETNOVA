import { Link } from 'react-router-dom';

export default function Welcome() {
  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <div className="card space-y-5 text-center">
        <p className="text-5xl" aria-hidden="true">🐾</p>
        <h1 className="text-3xl font-extrabold">Welcome to PetNova</h1>
        <p className="text-cocoa-soft">Add clear photos of your pet to help identify them and improve matching if they ever go missing. You can also skip this and explore first.</p>
        <Link to="/dashboard?tab=pets" className="btn-primary w-full">Add your pet and photos</Link>
        <Link to="/" className="btn-ghost w-full">Skip for now and explore PetNova</Link>
      </div>
    </div>
  );
}
