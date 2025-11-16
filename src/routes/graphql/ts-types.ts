import DataLoader from 'dataloader';

// Type definitions for resolver arguments and parent objects
export interface UserParent {
  id: string;
  name: string;
  balance: number;
  userSubscribedTo?: Array<{ subscriberId: string; authorId: string }>;
  subscribedToUser?: Array<{ subscriberId: string; authorId: string }>;
}

export interface MemberTypeParent {
  id: string;
  discount: number;
  postsLimitPerMonth: number;
}

export interface Loaders {
  userLoader: DataLoader<string, UserParent | null>;
  profileLoader: DataLoader<string, ProfileParent | null>;
  postsByAuthorLoader: DataLoader<string, Array<{ id: string; title: string; content: string; authorId: string }>>;
  memberTypeLoader: DataLoader<string, MemberTypeParent | null>;
}

export interface ProfileParent {
  id: string;
  isMale: boolean;
  yearOfBirth: number;
  userId: string;
  memberTypeId: string;
}

export interface CreateUserArgs {
  dto: {
    name: string;
    balance: number;
  };
}

export interface ChangeUserArgs {
  id: string;
  dto: {
    name?: string;
    balance?: number;
  };
}

export interface CreatePostArgs {
  dto: {
    title: string;
    content: string;
    authorId: string;
  };
}

export interface ChangePostArgs {
  id: string;
  dto: {
    title?: string;
    content?: string;
  };
}

export interface CreateProfileArgs {
  dto: {
    isMale: boolean;
    yearOfBirth: number;
    userId: string;
    memberTypeId: string;
  };
}

export interface ChangeProfileArgs {
  id: string;
  dto: {
    isMale?: boolean;
    yearOfBirth?: number;
    memberTypeId?: string;
  };
}

export interface IdArgs {
  id: string;
}

export interface MemberTypeIdArgs {
  id: string;
}

export interface SubscribeArgs {
  userId: string;
  authorId: string;
}
