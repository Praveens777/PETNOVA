import { Link } from 'react-router-dom';

export default function Welcome() {
  return (
    <div className="mx-auto max-w-xl px-4 py-16">
      <div className="card space-y-5 text-center">
        <p className="text-5xl" aria-hidden="true">🐾</p>
        <h1 className="text-3xl font-extrabold">Welcome to PetNova</h1>
        <p className="text-cocoa-soft">Register your pet to get a license number and QR collar tag, or skip this and explore PetNova first.</p>
        <Link to="/dashboard?tab=add_pet" className="btn-primary w-full">Add your pet and photos</Link>
        <Link to="/feed" className="btn-ghost w-full">Explore Community Feed</Link>
        <Link to="/" className="btn-ghost w-full">Skip for now and go Home</Link>
      </div>
    </div>
  );
}
