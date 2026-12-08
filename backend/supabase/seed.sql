-- OPTIONAL demo data. Every row is flagged is_demo = true, shows a "Demo" badge in the UI and is excluded from
-- the homepage statistics. Demo rows have no AI embedding, so they never appear in photo-match results.
-- Replace <YOUR_USER_ID> with your auth user id (Supabase -> Authentication -> Users) before running.
do $$
declare uid uuid := '<YOUR_USER_ID>';
begin
  insert into lost_reports (owner_id, pet_name, species, breed, age, gender, color, marks, collar, last_seen, city, locality, landmark, lat, lng, description, is_demo)
  values
   (uid, 'Demo: Coco', 'Dog', 'Indie', '2 years', 'Female', 'Brown', 'White patch on chest', 'Blue collar', now() - interval '2 days', 'Bengaluru', 'Indiranagar', 'Near 100 Feet Road', 12.9784, 77.6408, 'Demo listing for the PetNova showcase.', true),
   (uid, 'Demo: Simba', 'Cat', 'Persian', '4 years', 'Male', 'Cream', 'Blue eyes', 'Red collar with bell', now() - interval '1 day', 'Bengaluru', 'Koramangala', 'Near Sony World Junction', 12.9352, 77.6245, 'Demo listing for the PetNova showcase.', true);
  insert into found_reports (owner_id, species, breed, age, gender, color, marks, condition, has_pet, found_at, city, locality, landmark, lat, lng, description, is_demo)
  values
   (uid, 'Dog', 'Indie', '1-2 years', 'Female', 'Brown', 'White chest patch', 'Healthy', true, now() - interval '1 day', 'Bengaluru', 'Domlur', 'Near Domlur flyover', 12.9609, 77.6387, 'Demo listing for the PetNova showcase.', true);
  insert into rescue_orgs (name, org_type, city, address, services, phone, status, is_demo, lat, lng)
  values
   ('Demo Paws Rescue Trust', 'NGO', 'Bengaluru', 'Fictional address, Bengaluru', 'Rescue, ambulance, adoption (demo entry)', '0000000000', 'verified', true, 12.9716, 77.5946),
   ('Demo City Vet Clinic', 'Veterinary Clinic', 'Bengaluru', 'Fictional address, Bengaluru', 'Emergency care, vaccination (demo entry)', '0000000000', 'verified', true, 12.9352, 77.6245);
  insert into reunion_stories (owner_id, pet_name, species, story, city, status, is_demo)
  values (uid, 'Demo: Bruno', 'Dog', 'Demo story: Bruno slipped out during a festival and was returned within a day after a neighbour shared his report. (Sample text for the showcase.)', 'Bengaluru', 'approved', true);
end $$;
