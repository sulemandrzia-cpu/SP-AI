import React, { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType, testFirestoreConnection } from '../lib/firebase';
import type { UserRole } from '../types/spai';

export interface StaffProfile {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  departments: string[];
  active: boolean;
  orgId: string;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: StaffProfile | null;
  allProfiles: StaffProfile[];
  effectiveRole: UserRole;
  previewRole: UserRole | null;
  setPreviewRole: (role: UserRole | null) => void;
  authLoading: boolean;
  authError: string | null;
  isOfflineDetected: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  getIdToken: () => Promise<string>;
  updateStaffRole: (targetUid: string, role: UserRole, departments: string[], active: boolean) => Promise<void>;
  canEditProduction: boolean;
  canEnterProductionData: boolean;
  canApproveBmrRegister: boolean;
  canEditRawMaterials: boolean;
  canApproveQa: boolean;
  canEditRegulatory: boolean;
  canEditRnd: boolean;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const OWNER_EMAIL = 'sulemandrzia@gmail.com';

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [allProfiles, setAllProfiles] = useState<StaffProfile[]>([]);
  const [previewRole, setPreviewRole] = useState<UserRole | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isOfflineDetected, setIsOfflineDetected] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthError(null);
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setAllProfiles([]);
        setAuthLoading(false);
        return;
      }

      try {
        const connected = await testFirestoreConnection();
        setIsOfflineDetected(!connected);

        const isOwner = (user.email || '').toLowerCase() === OWNER_EMAIL;
        if (isOwner) {
          const adminRef = doc(db, 'admins', user.uid);
          const adminSnap = await getDoc(adminRef);
          if (!adminSnap.exists()) {
            await setDoc(adminRef, {
              uid: user.uid,
              email: user.email || OWNER_EMAIL,
              createdAt: serverTimestamp(),
            });
          }
        }

        const profileRef = doc(db, 'profiles', user.uid);
        const profileSnap = await getDoc(profileRef);
        if (!profileSnap.exists()) {
          const newProfile: StaffProfile = {
            uid: user.uid,
            name: user.displayName || (isOwner ? 'Suleman Ahmed' : user.email?.split('@')[0] || 'Staff Member'),
            email: user.email || '',
            role: isOwner ? 'Administrator' : 'Viewer',
            departments: isOwner ? ['Production', 'QA', 'Regulatory', 'R&D', 'Store'] : ['Production'],
            active: true,
            orgId: 'sindhco',
          };
          await setDoc(profileRef, {
            ...newProfile,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setProfile(newProfile);
        } else {
          const data = profileSnap.data() as StaffProfile;
          setProfile({
            uid: data.uid,
            name: data.name,
            email: data.email,
            role: isOwner ? 'Administrator' : data.role,
            departments: Array.isArray(data.departments) ? data.departments : [],
            active: data.active !== false,
            orgId: data.orgId || 'sindhco',
          });
        }
      } catch (err) {
        const mapped = handleFirestoreError(err, OperationType.GET, `profiles/${user.uid}`);
        setAuthError(mapped.message);
      } finally {
        setAuthLoading(false);
      }
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    if (!firebaseUser || !profile) return;
    if ((firebaseUser.email || '').toLowerCase() !== OWNER_EMAIL) {
      setAllProfiles([profile]);
      return;
    }
    const unsub = onSnapshot(
      collection(db, 'profiles'),
      (snap) => {
        const list: StaffProfile[] = snap.docs.map((d) => {
          const data = d.data() as StaffProfile;
          return {
            uid: data.uid,
            name: data.name,
            email: data.email,
            role: data.role,
            departments: Array.isArray(data.departments) ? data.departments : [],
            active: data.active !== false,
            orgId: data.orgId || 'sindhco',
          };
        });
        setAllProfiles(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'profiles');
        setAllProfiles([profile]);
      },
    );
    return () => unsub();
  }, [firebaseUser, profile]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setAuthError(msg);
    }
  };

  const signOut = async () => {
    setPreviewRole(null);
    await firebaseSignOut(auth);
  };

  const getIdToken = async (): Promise<string> => {
    if (!auth.currentUser) throw new Error('Not signed in');
    return auth.currentUser.getIdToken();
  };

  const updateStaffRole = async (targetUid: string, role: UserRole, departments: string[], active: boolean) => {
    const targetRef = doc(db, 'profiles', targetUid);
    try {
      await updateDoc(targetRef, {
        role,
        departments,
        active,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      throw handleFirestoreError(err, OperationType.UPDATE, `profiles/${targetUid}`);
    }
  };

  const baseRole: UserRole = profile?.role || 'Viewer';
  const effectiveRole: UserRole = baseRole === 'Administrator' && previewRole ? previewRole : baseRole;

  const value = useMemo<AuthContextValue>(() => {
    const isAdmin = effectiveRole === 'Administrator';
    const canEnterProd = isAdmin || effectiveRole === 'Production';
    return {
      firebaseUser,
      profile,
      allProfiles,
      effectiveRole,
      previewRole,
      setPreviewRole,
      authLoading,
      authError,
      isOfflineDetected,
      signInWithGoogle,
      signOut,
      getIdToken,
      updateStaffRole,
      isAdmin,
      canEditProduction: canEnterProd,
      canEnterProductionData: canEnterProd,
      canApproveBmrRegister: isAdmin || effectiveRole === 'QA',
      canEditRawMaterials: isAdmin || effectiveRole === 'Store' || effectiveRole === 'QA',
      canApproveQa: isAdmin || effectiveRole === 'QA',
      canEditRegulatory: isAdmin || effectiveRole === 'Regulatory' || effectiveRole === 'QA',
      canEditRnd: isAdmin || effectiveRole === 'R&D',
    };
  }, [firebaseUser, profile, allProfiles, effectiveRole, previewRole, authLoading, authError, isOfflineDetected]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
