import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { auth } from '../config/firebase';
import { getUserProfile, logoutUser, checkAndSeedDatabase } from '../services/api';
import { UserProfile, Role } from '../types';

interface AuthContextType {
  user: FirebaseUser | null;
  profile: UserProfile | null;
  effectiveRole: Role | null;
  loading: boolean;
  devMode: boolean;
  isDemoUser: boolean;
  toggleDevModeRole: () => void;
  refreshProfile: () => Promise<void>;
  signInDemo: (role: Role) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  effectiveRole: null,
  loading: true,
  devMode: false,
  isDemoUser: false,
  toggleDevModeRole: () => {},
  refreshProfile: async () => {},
  signInDemo: async () => {},
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [devModeRole, setDevModeRole] = useState<Role | null>(null);
  const [isDemoUser, setIsDemoUser] = useState(false);

  const fetchProfile = async (uid: string) => {
    try {
      const p = await getUserProfile(uid);
      setProfile(p);
    } catch (error) {
      console.error("Error fetching profile:", error);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      // If we are currently running a demo user session, do not override unless firebaseUser logs in
      if (firebaseUser) {
        setIsDemoUser(false);
        setUser(firebaseUser);
        await fetchProfile(firebaseUser.uid);
      } else if (!isDemoUser) {
        setUser(null);
        setProfile(null);
        setDevModeRole(null);
      }
      setLoading(false);
    });

    return unsubscribe;
  }, [isDemoUser]);

  const toggleDevModeRole = () => {
    const current = devModeRole || profile?.role || 'Customer';
    const nextRole: Role = current === 'Customer' ? 'Bidder' : 'Customer';
    setDevModeRole(nextRole);
    if (isDemoUser && profile) {
      setProfile({
        ...profile,
        role: nextRole
      });
    }
  };

  const refreshProfile = async () => {
    if (user && !isDemoUser) {
      await fetchProfile(user.uid);
    }
  };

  const signInDemo = async (role: Role) => {
    setIsDemoUser(true);
    const mockUid = role === 'Customer' ? 'demo-customer-001' : 'demo-bidder-001';
    const mockEmail = role === 'Customer' ? 'rajesh.farmer@agribids.demo' : 'karan.contractor@agribids.demo';
    const mockName = role === 'Customer' ? 'Rajesh Patel (Farmer)' : 'Karan Singh (Agri Contractor)';

    const mockFirebaseUser: Partial<FirebaseUser> = {
      uid: mockUid,
      email: mockEmail,
      displayName: mockName,
    };

    const mockProfile: UserProfile = {
      uid: mockUid,
      email: mockEmail,
      role: role,
      displayName: mockName,
      farmOrBusinessName: role === 'Customer' ? 'Patel Farms, Punjab' : 'Karan Agro Machinery Ltd.',
      createdAt: Date.now(),
    };

    setUser(mockFirebaseUser as FirebaseUser);
    setProfile(mockProfile);
    setDevModeRole(role);
    
    // Seed mock data if open orders are empty
    try {
      await checkAndSeedDatabase();
    } catch (e) {
      // Ignore if offline
    }
  };

  const signOut = async () => {
    setIsDemoUser(false);
    setUser(null);
    setProfile(null);
    setDevModeRole(null);
    try {
      await logoutUser();
    } catch (e) {
      // Ignore
    }
  };

  const effectiveRole = devModeRole || profile?.role || null;

  return (
    <AuthContext.Provider value={{
      user,
      profile,
      effectiveRole,
      loading,
      devMode: !!devModeRole,
      isDemoUser,
      toggleDevModeRole,
      refreshProfile,
      signInDemo,
      signOut
    }}>
      {children}
    </AuthContext.Provider>
  );
};
