/**
 * Profile Upload Service for NEXCHAT
 * Uses Multi-Vault Cloudinary Media Pipeline (free, direct client-side unsigned upload)
 * with graceful fallback to Vercel Blob and local Data URLs.
 */
import { db } from '../../firebase-config.js';
import { doc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js';
import { uploadImageToCloudinary } from './cloudinary.js';
import { uploadToImageKit } from './imagekit-vault.js';
import { storageApiClient } from './storage-api-client.js';
import { getFirebaseAuthorizationHeaders } from './firebase-auth-header.js';

/**
 * Uploads a profile picture directly to Cloudinary (no backend/Vercel required).
 * Falls back to /api/upload (if deployed on Vercel) or Base64 data URL.
 *
 * @param {File|Blob} file - The image file to upload
 * @param {string} uid - Firebase User ID
 * @returns {Promise<string>} Public URL of the uploaded image
 */
export async function uploadProfilePicture(file, uid) {
  if (!file) {
    throw new Error('No file provided for upload');
  }

  // 1. Primary Strategy: ImageKit Multi-Vault Pool (12 direct edge vaults)
  try {
    const ikRes = await uploadToImageKit(file, {
      folder: '/nexchat-avatars',
      uid: uid || 'guest',
    });
    if (ikRes && ikRes.url) {
      console.log('[PROFILE] Avatar saved to ImageKit:', ikRes.url);
      return ikRes.url;
    }
  } catch (ikErr) {
    console.warn('[PROFILE] ImageKit upload warning, trying Storage API Gateway:', ikErr?.message);
  }

  // 2. Secondary Strategy: Standalone Storage API Gateway (Vercel Blob via HTTPS microservice)
  try {
    const res = await storageApiClient.uploadProfile(file, {
      userId: uid || 'guest',
      fileName: file.name || 'avatar.jpg',
      type: 'avatar',
    });
    if (res && res.success && res.url) {
      console.log('[PROFILE] Avatar saved via Storage API Gateway:', res.url);
      return res.url;
    }
  } catch (apiErr) {
    console.warn('[PROFILE] Storage API Gateway notice, falling back to direct Cloudinary:', apiErr.message);
  }

  // 3. Tertiary Strategy: Direct Client-Side Cloudinary Upload
  try {
    const cldRes = await uploadImageToCloudinary(file, {
      folder: 'nexchat-avatars',
    });
    if (cldRes && (cldRes.secure_url || cldRes.url)) {
      console.log('[PROFILE] Avatar saved to Cloudinary:', cldRes.secure_url || cldRes.url);
      return cldRes.secure_url || cldRes.url;
    }
  } catch (cldErr) {
    console.warn('[PROFILE] Cloudinary upload warning, trying serverless endpoint fallback:', cldErr.message);
  }

  // 2. Secondary Strategy: Vercel Blob /api/upload (if hosted on Vercel)
  const safeUid = uid || 'guest';
  const cleanName = (file.name || 'avatar.jpg').replace(/[^a-zA-Z0-9._-]/g, '_');
  const filename = `avatars/${safeUid}/${Date.now()}_${cleanName}`;

  try {
    const response = await fetch(`/api/upload?type=profile&filename=${encodeURIComponent(filename)}`, {
      method: 'POST',
      headers: {
        'x-filename': filename,
        'x-upload-type': 'profile',
        ...await getFirebaseAuthorizationHeaders(),
      },
      body: file,
    });

    if (response.ok) {
      const data = await response.json();
      if (data.url) {
        return data.url;
      }
    }
  } catch (apiErr) {
    console.warn('[PROFILE] Serverless endpoint offline, using local preview fallback:', apiErr.message);
  }

  // 3. Resilient Fallback: Downscaled Canvas Base64 (<35KB, safely below Firestore 1MB document ceiling)
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const img = new Image();
        img.onload = () => {
          try {
            const canvas = document.createElement('canvas');
            const maxDim = 256;
            let width = img.width || maxDim;
            let height = img.height || maxDim;
            if (width > height) {
              if (width > maxDim) {
                height = Math.round((height * maxDim) / width);
                width = maxDim;
              }
            } else {
              if (height > maxDim) {
                width = Math.round((width * maxDim) / height);
                height = maxDim;
              }
            }
            canvas.width = Math.max(1, width);
            canvas.height = Math.max(1, height);
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.75);
              resolve(compressedDataUrl);
              return;
            }
            resolve(e.target.result);
          } catch (canvasErr) {
            resolve(e.target.result);
          }
        };
        img.onerror = () => resolve(e.target.result);
        img.src = e.target.result;
      } catch (_) {
        resolve(e.target.result);
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

/**
 * Updates user profile photo and details in Firestore (users/{uid})
 * @param {string} uid 
 * @param {string} photoURL 
 * @param {object} additionalData - Optional extra fields (displayName, bio, etc.)
 */
export async function saveUserProfile(uid, photoURL, additionalData = {}) {
  if (!uid) throw new Error('User ID is required');

  const userRef = doc(db, 'users', uid);
  const payload = {
    photoURL: photoURL,
    avatar: photoURL,
    profilePic: photoURL,
    profilePicUrl: photoURL,
    updatedAt: serverTimestamp(),
    ...additionalData,
  };

  await setDoc(userRef, payload, { merge: true });
  return payload;
}
