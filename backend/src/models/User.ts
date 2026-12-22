import mongoose, { Schema, type Document as MongoDoc } from 'mongoose';

export interface IRefreshTokenEntry {
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  userAgent?: string;
  createdAt: Date;
}

export interface IPushSubscriptionEntry {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  createdAt: Date;
}

export interface IUser extends MongoDoc {
  name: string;
  email: string;
  passwordHash?: string | null;
  googleSub?: string | null;
  authProviders: Array<'password' | 'google'>;
  avatarUrl?: string | null;
  emailVerified: boolean;
  onboardingCompleted: boolean;
  emailVerificationToken?: {
    tokenHash: string;
    expiresAt: Date;
  } | null;
  resetToken?: {
    tokenHash: string;
    expiresAt: Date;
  } | null;
  preferences: {
    theme: 'light' | 'dark' | 'system';
    defaultCurrency: string;
    locale: string;
  };
  refreshTokens: IRefreshTokenEntry[];
  revokedFamilies: Array<{ familyId: string; revokedAt: Date }>;
  pushSubscriptions: IPushSubscriptionEntry[];
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 160 },
    passwordHash: { type: String, required: false, default: null, select: false },
    googleSub: { type: String, default: null, select: false },
    authProviders: {
      type: [{ type: String, enum: ['password', 'google'] }],
      default: ['password'],
    },
    avatarUrl: { type: String, default: null },
    emailVerified: { type: Boolean, default: false },
    onboardingCompleted: { type: Boolean, default: false },
    emailVerificationToken: {
      type: {
        tokenHash: { type: String, required: true },
        expiresAt: { type: Date, required: true },
      },
      default: null,
      select: false,
    },
    resetToken: {
      type: {
        tokenHash: { type: String, required: true },
        expiresAt: { type: Date, required: true },
      },
      default: null,
      select: false,
    },
    preferences: {
      theme: { type: String, enum: ['light', 'dark', 'system'], default: 'system' },
      defaultCurrency: { type: String, default: 'INR' },
      locale: { type: String, default: 'en-IN' },
    },
    refreshTokens: {
      type: [
        {
          tokenHash: { type: String, required: true },
          familyId: { type: String, required: true },
          expiresAt: { type: Date, required: true },
          userAgent: { type: String },
          createdAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
      select: false,
    },
    revokedFamilies: {
      type: [
        {
          familyId: { type: String, required: true },
          revokedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
      select: false,
    },
    pushSubscriptions: {
      type: [
        {
          endpoint: { type: String, required: true },
          keys: {
            p256dh: { type: String, required: true },
            auth: { type: String, required: true },
          },
          userAgent: { type: String },
          createdAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    lastLoginAt: { type: Date },
  },
  { timestamps: true, collection: 'users' }
);

UserSchema.index(
  { googleSub: 1 },
  {
    unique: true,
    partialFilterExpression: { googleSub: { $type: 'string' } },
  }
);

export const UserModel = mongoose.model<IUser>('User', UserSchema);
