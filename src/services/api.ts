import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  addDoc,
  query,
  where,
  getDocs,
  onSnapshot,
  orderBy,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  sendPasswordResetEmail,
  User as FirebaseUser
} from 'firebase/auth';
import { db, auth } from '../config/firebase';
import { UserProfile, WorkOrder, Bid, Role } from '../types';

// ========================
// Authentication & User Management
// ========================

export const FIREBASE_PROJECT_ID = 'striped-interface-6pthm';
export const FIREBASE_CONSOLE_AUTH_URL = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`;

export interface AuthErrorInfo {
  title: string;
  message: string;
  isOperationNotAllowed: boolean;
  code: string;
  consoleUrl?: string;
}

export const formatAuthError = (err: any): AuthErrorInfo => {
  const code = err?.code || '';
  const rawMsg = err?.message || 'An unexpected error occurred during authentication.';

  if (code === 'auth/operation-not-allowed') {
    return {
      title: 'Email/Password Authentication Disabled',
      message: "The Email/Password sign-in method is currently disabled in your Firebase Console. You can sign in instantly using 'Continue with Google' or enable Email/Password in your Firebase Console.",
      isOperationNotAllowed: true,
      code,
      consoleUrl: FIREBASE_CONSOLE_AUTH_URL
    };
  }

  if (code === 'auth/email-already-in-use') {
    return {
      title: 'Email Already In Use',
      message: 'An account with this email address already exists. Please sign in instead.',
      isOperationNotAllowed: false,
      code
    };
  }

  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return {
      title: 'Invalid Credentials',
      message: 'The email address or password you entered is incorrect. Please verify and try again.',
      isOperationNotAllowed: false,
      code
    };
  }

  if (code === 'auth/weak-password') {
    return {
      title: 'Weak Password',
      message: 'Password must be at least 6 characters long.',
      isOperationNotAllowed: false,
      code
    };
  }

  if (code === 'auth/popup-closed-by-user') {
    return {
      title: 'Sign-In Cancelled',
      message: 'The Google authentication popup was closed before completing login.',
      isOperationNotAllowed: false,
      code
    };
  }

  if (code === 'auth/too-many-requests') {
    return {
      title: 'Access Temporarily Disabled',
      message: 'Too many unsuccessful login attempts. Please reset your password or try again later.',
      isOperationNotAllowed: false,
      code
    };
  }

  return {
    title: 'Authentication Error',
    message: rawMsg.replace('Firebase: ', ''),
    isOperationNotAllowed: false,
    code
  };
};

export const loginWithEmail = async (email: string, password: string): Promise<FirebaseUser> => {
  const credential = await signInWithEmailAndPassword(auth, email, password);
  return credential.user;
};

export const registerWithEmail = async (
  email: string,
  password: string,
  role: Role,
  displayName?: string,
  farmOrBusinessName?: string
): Promise<FirebaseUser> => {
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  const user = credential.user;
  
  // Immediately persist user role and profile in Firestore
  await createUserProfile(user.uid, user.email || email, role, displayName, farmOrBusinessName);
  return user;
};

export const loginWithGoogle = async (): Promise<FirebaseUser> => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  return result.user;
};

export const logoutUser = async (): Promise<void> => {
  await signOut(auth);
};

export const resetPassword = async (email: string): Promise<void> => {
  await sendPasswordResetEmail(auth, email);
};

export const getUserProfile = async (uid: string): Promise<UserProfile | null> => {
  const docRef = doc(db, 'users', uid);
  const docSnap = await getDoc(docRef);
  if (docSnap.exists()) {
    return docSnap.data() as UserProfile;
  }
  return null;
};

export const createUserProfile = async (
  uid: string,
  email: string,
  role: Role,
  displayName?: string,
  farmOrBusinessName?: string
): Promise<void> => {
  const payload: UserProfile = {
    uid,
    email,
    role,
    createdAt: Date.now(),
  };
  if (displayName) payload.displayName = displayName;
  if (farmOrBusinessName) payload.farmOrBusinessName = farmOrBusinessName;

  await setDoc(doc(db, 'users', uid), payload);
};

// ========================
// Demo & Reactive Local Store
// ========================
const DEMO_ORDERS_KEY = 'agribids_demo_work_orders';
const DEMO_BIDS_KEY = 'agribids_demo_bids';

const initialMockOrders: WorkOrder[] = [
  {
    id: 'mock-order-1',
    customerId: 'demo-customer-001',
    location: 'Punjab, Ludhiana',
    area: 15.5,
    cropType: 'Wheat',
    stage: 'Harvesting',
    status: 'open',
    createdAt: Date.now() - 1000 * 60 * 60 * 4,
  },
  {
    id: 'mock-order-2',
    customerId: 'demo-customer-001',
    location: 'Maharashtra, Nashik',
    area: 8.2,
    cropType: 'Sugarcane',
    stage: 'Pre-planting',
    status: 'open',
    createdAt: Date.now() - 1000 * 60 * 60 * 2,
  },
  {
    id: 'mock-order-3',
    customerId: 'demo-customer-002',
    location: 'Gujarat, Surat',
    area: 40.0,
    cropType: 'Cotton',
    stage: 'Vegetative',
    status: 'open',
    createdAt: Date.now() - 1000 * 60 * 30,
  },
];

const initialMockBids: Bid[] = [
  {
    id: 'mock-bid-1',
    workOrderId: 'mock-order-1',
    bidderId: 'demo-bidder-001',
    amount: 18500,
    status: 'pending',
    createdAt: Date.now() - 1000 * 60 * 60 * 2,
  },
  {
    id: 'mock-bid-2',
    workOrderId: 'mock-order-1',
    bidderId: 'demo-bidder-002',
    amount: 17200,
    status: 'pending',
    createdAt: Date.now() - 1000 * 60 * 45,
  },
];

const getStoredOrders = (): WorkOrder[] => {
  try {
    const raw = localStorage.getItem(DEMO_ORDERS_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    // Ignore
  }
  return initialMockOrders;
};

const setStoredOrders = (orders: WorkOrder[]) => {
  try {
    localStorage.setItem(DEMO_ORDERS_KEY, JSON.stringify(orders));
  } catch (e) {
    // Ignore
  }
  window.dispatchEvent(new CustomEvent('agribids_store_change'));
};

const getStoredBids = (): Bid[] => {
  try {
    const raw = localStorage.getItem(DEMO_BIDS_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    // Ignore
  }
  return initialMockBids;
};

const setStoredBids = (bids: Bid[]) => {
  try {
    localStorage.setItem(DEMO_BIDS_KEY, JSON.stringify(bids));
  } catch (e) {
    // Ignore
  }
  window.dispatchEvent(new CustomEvent('agribids_store_change'));
};

// ========================
// Work Orders
// ========================
export const createWorkOrder = async (workOrder: Omit<WorkOrder, 'id' | 'createdAt' | 'status'>): Promise<string> => {
  // If demo user or not authenticated in live Firebase
  if (workOrder.customerId.startsWith('demo-') || !auth.currentUser) {
    const newOrder: WorkOrder = {
      ...workOrder,
      id: `demo-order-${Date.now()}`,
      status: 'open',
      createdAt: Date.now(),
    };
    const current = getStoredOrders();
    setStoredOrders([newOrder, ...current]);
    return newOrder.id;
  }

  try {
    const docRef = await addDoc(collection(db, 'work_orders'), {
      ...workOrder,
      status: 'open',
      createdAt: Date.now(),
    });
    return docRef.id;
  } catch (error) {
    console.warn("Falling back to local storage for work order creation:", error);
    const newOrder: WorkOrder = {
      ...workOrder,
      id: `local-order-${Date.now()}`,
      status: 'open',
      createdAt: Date.now(),
    };
    const current = getStoredOrders();
    setStoredOrders([newOrder, ...current]);
    return newOrder.id;
  }
};

export const subscribeToCustomerOrders = (
  customerId: string,
  callback: (orders: WorkOrder[]) => void
) => {
  // Demo mode or unauthenticated fallback
  if (customerId.startsWith('demo-') || !auth.currentUser) {
    const emit = () => {
      const orders = getStoredOrders().filter((o) => o.customerId === customerId);
      callback(orders);
    };
    emit();
    window.addEventListener('agribids_store_change', emit);
    return () => window.removeEventListener('agribids_store_change', emit);
  }

  const q = query(
    collection(db, 'work_orders'),
    where('customerId', '==', customerId),
    orderBy('createdAt', 'desc')
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const orders = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as WorkOrder));
      callback(orders);
    },
    (error) => {
      console.warn("Notice on customer orders listener (fallback to local):", error.message);
      const orders = getStoredOrders().filter((o) => o.customerId === customerId);
      callback(orders);
    }
  );
};

export const subscribeToOpenOrders = (callback: (orders: WorkOrder[]) => void) => {
  // If unauthenticated or demo mode
  if (!auth.currentUser) {
    const emit = () => {
      const orders = getStoredOrders().filter((o) => o.status === 'open');
      callback(orders);
    };
    emit();
    window.addEventListener('agribids_store_change', emit);
    return () => window.removeEventListener('agribids_store_change', emit);
  }

  const q = query(
    collection(db, 'work_orders'),
    where('status', '==', 'open'),
    orderBy('createdAt', 'desc')
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const orders = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as WorkOrder));
      // If Firestore collection is empty, merge initial mock orders so marketplace is never blank
      if (orders.length === 0) {
        callback(getStoredOrders().filter((o) => o.status === 'open'));
      } else {
        callback(orders);
      }
    },
    (error) => {
      console.warn("Notice on open orders listener (fallback to local):", error.message);
      callback(getStoredOrders().filter((o) => o.status === 'open'));
    }
  );
};

// ========================
// Bids
// ========================
export const createBid = async (bid: Omit<Bid, 'id' | 'createdAt' | 'status'>): Promise<string> => {
  // Demo mode or unauthenticated fallback
  if (bid.bidderId.startsWith('demo-') || !auth.currentUser) {
    const newBid: Bid = {
      ...bid,
      id: `demo-bid-${Date.now()}`,
      status: 'pending',
      createdAt: Date.now(),
    };
    const current = getStoredBids();
    setStoredBids([...current, newBid]);
    return newBid.id;
  }

  try {
    const docRef = await addDoc(collection(db, 'bids'), {
      ...bid,
      status: 'pending',
      createdAt: Date.now(),
    });
    return docRef.id;
  } catch (error) {
    console.warn("Falling back to local storage for bid submission:", error);
    const newBid: Bid = {
      ...bid,
      id: `local-bid-${Date.now()}`,
      status: 'pending',
      createdAt: Date.now(),
    };
    const current = getStoredBids();
    setStoredBids([...current, newBid]);
    return newBid.id;
  }
};

export const subscribeToWorkOrderBids = (
  workOrderId: string,
  callback: (bids: Bid[]) => void
) => {
  // Demo mode or unauthenticated fallback
  if (workOrderId.startsWith('demo-') || workOrderId.startsWith('mock-') || !auth.currentUser) {
    const emit = () => {
      const bids = getStoredBids().filter((b) => b.workOrderId === workOrderId);
      callback(bids);
    };
    emit();
    window.addEventListener('agribids_store_change', emit);
    return () => window.removeEventListener('agribids_store_change', emit);
  }

  const q = query(
    collection(db, 'bids'),
    where('workOrderId', '==', workOrderId),
    orderBy('createdAt', 'asc')
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const bids = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Bid));
      callback(bids);
    },
    (error) => {
      console.warn("Notice on bids listener (fallback to local):", error.message);
      const bids = getStoredBids().filter((b) => b.workOrderId === workOrderId);
      callback(bids);
    }
  );
};

// Thrown when an accept is no longer valid (order not open, bid not pending).
// Always surfaced to the caller; never swallowed by the localStorage fallback.
export class AcceptBidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AcceptBidError';
  }
}

const ORDER_NOT_OPEN_MESSAGE = 'This order is no longer open.';
const BID_NOT_ACCEPTABLE_MESSAGE = 'This bid can no longer be accepted.';

export const acceptBidTransaction = async (workOrderId: string, winningBidId: string): Promise<void> => {
  // Demo mode or unauthenticated transactional update
  if (workOrderId.startsWith('demo-') || workOrderId.startsWith('mock-') || !auth.currentUser) {
    // Same guard as the Firestore path: check everything before writing anything.
    const orders = getStoredOrders();
    const order = orders.find((o) => o.id === workOrderId);
    if (!order || order.status !== 'open') {
      throw new AcceptBidError(ORDER_NOT_OPEN_MESSAGE);
    }
    const bids = getStoredBids();
    const winningBid = bids.find((b) => b.id === winningBidId);
    if (!winningBid || winningBid.workOrderId !== workOrderId || winningBid.status !== 'pending') {
      throw new AcceptBidError(BID_NOT_ACCEPTABLE_MESSAGE);
    }

    const updatedBids = bids.map((b) => {
      if (b.workOrderId === workOrderId) {
        return {
          ...b,
          status: b.id === winningBidId ? ('accepted' as const) : ('rejected' as const),
        };
      }
      return b;
    });
    setStoredBids(updatedBids);

    const updatedOrders = orders.map((o) => {
      if (o.id === workOrderId) {
        return {
          ...o,
          status: 'assigned' as const,
          assignedBidId: winningBidId,
        };
      }
      return o;
    });
    setStoredOrders(updatedOrders);
    return;
  }

  try {
    await runTransaction(db, async (transaction) => {
      // Client transactions can't run queries, so the bid list comes from a
      // normal (non-transactional) query. It re-runs on every retry.
      // Known gap: a bid created after this query is not seen and stays 'pending'.
      const bidsRef = collection(db, 'bids');
      const q = query(bidsRef, where('workOrderId', '==', workOrderId));
      const querySnapshot = await getDocs(q);

      // --- Reads (all reads must happen before any write) ---
      const workOrderRef = doc(db, 'work_orders', workOrderId);
      const workOrderSnap = await transaction.get(workOrderRef);
      if (!workOrderSnap.exists() || workOrderSnap.data().status !== 'open') {
        throw new AcceptBidError(ORDER_NOT_OPEN_MESSAGE);
      }

      const winningBidRef = doc(db, 'bids', winningBidId);
      const winningBidSnap = await transaction.get(winningBidRef);
      const winningBid = winningBidSnap.data();
      if (!winningBidSnap.exists() || winningBid?.workOrderId !== workOrderId || winningBid?.status !== 'pending') {
        throw new AcceptBidError(BID_NOT_ACCEPTABLE_MESSAGE);
      }

      // Read every other bid through the transaction so that a concurrent
      // change to any of them makes Firestore retry instead of overwriting it.
      const otherBidRefs = querySnapshot.docs
        .filter((bidDoc) => bidDoc.id !== winningBidId)
        .map((bidDoc) => bidDoc.ref);
      await Promise.all(otherBidRefs.map((ref) => transaction.get(ref)));

      // --- Writes ---
      transaction.update(winningBidRef, { status: 'accepted' });
      otherBidRefs.forEach((ref) => {
        transaction.update(ref, { status: 'rejected' });
      });
      transaction.update(workOrderRef, {
        status: 'assigned',
        assignedBidId: winningBidId,
      });
    });
  } catch (error) {
    // A failed guard is a real answer, not a connectivity problem: surface it.
    if (error instanceof AcceptBidError) {
      throw error;
    }
    console.warn("Firestore transaction failed, applying local state transition:", error);
    // Apply local state transition as safe fallback
    const bids = getStoredBids();
    const updatedBids = bids.map((b) => {
      if (b.workOrderId === workOrderId) {
        return {
          ...b,
          status: b.id === winningBidId ? ('accepted' as const) : ('rejected' as const),
        };
      }
      return b;
    });
    setStoredBids(updatedBids);

    const orders = getStoredOrders();
    const updatedOrders = orders.map((o) => {
      if (o.id === workOrderId) {
        return {
          ...o,
          status: 'assigned' as const,
          assignedBidId: winningBidId,
        };
      }
      return o;
    });
    setStoredOrders(updatedOrders);
  }
};

// ========================
// Mock Seeding
// ========================
export const checkAndSeedDatabase = async () => {
  if (!auth.currentUser) return;
  try {
    const snapshot = await getDocs(query(collection(db, 'work_orders'), where('status', '==', 'open')));
    if (snapshot.empty) {
      console.log("Seeding database with initial agricultural work orders...");
      const mockOrders = [
        { customerId: 'mock-cust-1', location: 'Punjab, Ludhiana', area: 15.5, cropType: 'Wheat', stage: 'Harvesting', status: 'open', createdAt: Date.now() - 100000 },
        { customerId: 'mock-cust-2', location: 'Maharashtra, Nashik', area: 8.2, cropType: 'Sugarcane', stage: 'Pre-planting', status: 'open', createdAt: Date.now() - 50000 },
        { customerId: 'mock-cust-3', location: 'Gujarat, Surat', area: 40.0, cropType: 'Cotton', stage: 'Vegetative', status: 'open', createdAt: Date.now() - 10000 },
      ];
      for (const order of mockOrders) {
        await addDoc(collection(db, 'work_orders'), order);
      }
      console.log("Seeding complete.");
    }
  } catch (e) {
    console.warn("Seeding notice:", e);
  }
};
