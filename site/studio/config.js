// Firebase web app settings for the Studio counter (project laaras-clothing).
// Fill in from Firebase console → Project settings → Your apps → Web app (register one called "Studio counter
// website" if there is none) → SDK setup and configuration → Config. These values are public by design;
// access is controlled by sign-in and the server's Studio Manager check, not by hiding them.
export const firebaseConfig = {
  apiKey: 'AIzaSyCe18hQ2TEy1Ei8Jl8R2bmzuOHA_Viwh5c',
  authDomain: 'laaras-clothing.firebaseapp.com',
  projectId: 'laaras-clothing',
  storageBucket: 'laaras-clothing.firebasestorage.app',
  messagingSenderId: '813680588460',
  appId: '1:813680588460:web:fb35b89e0d35be1cb61109',
};
export const REGION = 'asia-south1';
// Cities an admin may bill for (a Studio Manager is fixed to her own city).
export const CITIES = [{ id: 'bhiwani', name: 'Bhiwani' }];
