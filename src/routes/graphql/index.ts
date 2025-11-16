import { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { createGqlResponseSchema, gqlResponseSchema } from './schemas.js';
import {
  parse,
  validate,
  execute,
  GraphQLSchema,
  GraphQLObjectType,
  GraphQLString,
  GraphQLFloat,
  GraphQLBoolean,
  GraphQLInt,
  GraphQLList,
  GraphQLNonNull,
  GraphQLInputObjectType,
  GraphQLEnumType,
  GraphQLResolveInfo,
} from 'graphql';
import depthLimit from 'graphql-depth-limit';
import DataLoader from 'dataloader';
import { parseResolveInfo, ResolveTree } from 'graphql-parse-resolve-info';
import { UUIDType } from './types/uuid.js';

// Type definitions for resolver arguments and parent objects
interface UserParent {
  id: string;
  name: string;
  balance: number;
  userSubscribedTo?: Array<{ subscriberId: string; authorId: string }>;
  subscribedToUser?: Array<{ subscriberId: string; authorId: string }>;
}

interface MemberTypeParent {
  id: string;
  discount: number;
  postsLimitPerMonth: number;
}

interface Loaders {
  userLoader: DataLoader<string, UserParent | null>;
  profileLoader: DataLoader<string, ProfileParent | null>;
  postsByAuthorLoader: DataLoader<string, Array<{ id: string; title: string; content: string; authorId: string }>>;
  memberTypeLoader: DataLoader<string, MemberTypeParent | null>;
}

interface ProfileParent {
  id: string;
  isMale: boolean;
  yearOfBirth: number;
  userId: string;
  memberTypeId: string;
}

interface CreateUserArgs {
  dto: {
    name: string;
    balance: number;
  };
}

interface ChangeUserArgs {
  id: string;
  dto: {
    name?: string;
    balance?: number;
  };
}

interface CreatePostArgs {
  dto: {
    title: string;
    content: string;
    authorId: string;
  };
}

interface ChangePostArgs {
  id: string;
  dto: {
    title?: string;
    content?: string;
  };
}

interface CreateProfileArgs {
  dto: {
    isMale: boolean;
    yearOfBirth: number;
    userId: string;
    memberTypeId: string;
  };
}

interface ChangeProfileArgs {
  id: string;
  dto: {
    isMale?: boolean;
    yearOfBirth?: number;
    memberTypeId?: string;
  };
}

interface IdArgs {
  id: string;
}

interface MemberTypeIdArgs {
  id: string;
}

interface SubscribeArgs {
  userId: string;
  authorId: string;
}

// Helper function to check which subscription fields are needed
const getSubscriptionFields = (info: GraphQLResolveInfo): { userSubscribedTo: boolean; subscribedToUser: boolean } => {
  const parsedInfo = parseResolveInfo(info) as ResolveTree;
  if (!parsedInfo || !parsedInfo.fieldsByTypeName.User) {
    return { userSubscribedTo: false, subscribedToUser: false };
  }
  const fields = parsedInfo.fieldsByTypeName.User;
  return {
    userSubscribedTo: !!fields.userSubscribedTo,
    subscribedToUser: !!fields.subscribedToUser,
  };
};

const plugin: FastifyPluginAsyncTypebox = async (fastify) => {
  const { prisma } = fastify;

  // Create dataloaders
  const createLoaders = (): Loaders => {
    const userLoader = new DataLoader<string, UserParent | null>(async (ids) => {
      const users = await prisma.user.findMany({
        where: { id: { in: [...ids] } },
      });
      const userMap = new Map(users.map((user) => [user.id, user]));
      return ids.map((id) => userMap.get(id) || null);
    });

    const profileLoader = new DataLoader<string, ProfileParent | null>(async (userIds) => {
      const profiles = await prisma.profile.findMany({
        where: { userId: { in: [...userIds] } },
      });
      const profileMap = new Map(profiles.map((profile) => [profile.userId, profile]));
      return userIds.map((userId) => profileMap.get(userId) || null);
    });

    const postsByAuthorLoader = new DataLoader<string, Array<{ id: string; title: string; content: string; authorId: string }>>(
      async (authorIds) => {
        const posts = await prisma.post.findMany({
          where: { authorId: { in: [...authorIds] } },
        });
        const postsByAuthor = new Map<string, Array<{ id: string; title: string; content: string; authorId: string }>>();
        for (const post of posts) {
          if (!postsByAuthor.has(post.authorId)) {
            postsByAuthor.set(post.authorId, []);
          }
          postsByAuthor.get(post.authorId)!.push(post);
        }
        return authorIds.map((authorId) => postsByAuthor.get(authorId) || []);
      }
    );

    const memberTypeLoader = new DataLoader<string, MemberTypeParent | null>(async (ids) => {
      const memberTypes = await prisma.memberType.findMany({
        where: { id: { in: [...ids] } },
      });
      const memberTypeMap = new Map(memberTypes.map((mt) => [mt.id, mt]));
      return ids.map((id) => memberTypeMap.get(id) || null);
    });

    return {
      userLoader,
      profileLoader,
      postsByAuthorLoader,
      memberTypeLoader,
    };
  };

  const MemberTypeIdEnum = new GraphQLEnumType({
    name: 'MemberTypeId',
    values: {
      BASIC: { value: 'BASIC' },
      BUSINESS: { value: 'BUSINESS' },
    },
  });

  const MemberTypeType = new GraphQLObjectType({
    name: 'MemberType',
    fields: {
      id: { type: new GraphQLNonNull(MemberTypeIdEnum) },
      discount: { type: new GraphQLNonNull(GraphQLFloat) },
      postsLimitPerMonth: { type: new GraphQLNonNull(GraphQLInt) },
    },
  });

  const PostType = new GraphQLObjectType({
    name: 'Post',
    fields: {
      id: { type: new GraphQLNonNull(UUIDType) },
      title: { type: new GraphQLNonNull(GraphQLString) },
      content: { type: new GraphQLNonNull(GraphQLString) },
    },
  });

  const ProfileType = new GraphQLObjectType({
    name: 'Profile',
    fields: {
      id: { type: new GraphQLNonNull(UUIDType) },
      isMale: { type: new GraphQLNonNull(GraphQLBoolean) },
      yearOfBirth: { type: new GraphQLNonNull(GraphQLInt) },
      memberType: {
        type: new GraphQLNonNull(MemberTypeType),
        resolve: async (parent: ProfileParent, _args: unknown, context: { loaders: Loaders }) => {
          return context.loaders.memberTypeLoader.load(parent.memberTypeId);
        },
      },
    },
  });

  const UserType: GraphQLObjectType = new GraphQLObjectType({
    name: 'User',
    fields: () => ({
      id: { type: new GraphQLNonNull(UUIDType) },
      name: { type: new GraphQLNonNull(GraphQLString) },
      balance: { type: new GraphQLNonNull(GraphQLFloat) },
      profile: {
        type: ProfileType,
        resolve: async (parent: UserParent, _args: unknown, context: { loaders: Loaders }) => {
          return context.loaders.profileLoader.load(parent.id);
        },
      },
      posts: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(PostType))),
        resolve: async (parent: UserParent, _args: unknown, context: { loaders: Loaders }) => {
          return context.loaders.postsByAuthorLoader.load(parent.id);
        },
      },
      userSubscribedTo: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
        resolve: async (parent: UserParent, _args: unknown, context: { loaders: Loaders }) => {
          // If we have the data pre-loaded, use it
          if (parent.userSubscribedTo) {
            const authorIds = parent.userSubscribedTo.map((sub) => sub.authorId);
            return context.loaders.userLoader.loadMany(authorIds);
          }
          // Otherwise fallback to query
          return prisma.user.findMany({
            where: {
              subscribedToUser: {
                some: { subscriberId: parent.id },
              },
            },
          });
        },
      },
      subscribedToUser: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
        resolve: async (parent: UserParent, _args: unknown, context: { loaders: Loaders }) => {
          // If we have the data pre-loaded, use it
          if (parent.subscribedToUser) {
            const subscriberIds = parent.subscribedToUser.map((sub) => sub.subscriberId);
            return context.loaders.userLoader.loadMany(subscriberIds);
          }
          // Otherwise fallback to query
          return prisma.user.findMany({
            where: {
              userSubscribedTo: {
                some: { authorId: parent.id },
              },
            },
          });
        },
      },
    }),
  });

  const CreateUserInput = new GraphQLInputObjectType({
    name: 'CreateUserInput',
    fields: {
      name: { type: new GraphQLNonNull(GraphQLString) },
      balance: { type: new GraphQLNonNull(GraphQLFloat) },
    },
  });

  const ChangeUserInput = new GraphQLInputObjectType({
    name: 'ChangeUserInput',
    fields: {
      name: { type: GraphQLString },
      balance: { type: GraphQLFloat },
    },
  });

  const CreatePostInput = new GraphQLInputObjectType({
    name: 'CreatePostInput',
    fields: {
      title: { type: new GraphQLNonNull(GraphQLString) },
      content: { type: new GraphQLNonNull(GraphQLString) },
      authorId: { type: new GraphQLNonNull(UUIDType) },
    },
  });

  const ChangePostInput = new GraphQLInputObjectType({
    name: 'ChangePostInput',
    fields: {
      title: { type: GraphQLString },
      content: { type: GraphQLString },
    },
  });

  const CreateProfileInput = new GraphQLInputObjectType({
    name: 'CreateProfileInput',
    fields: {
      isMale: { type: new GraphQLNonNull(GraphQLBoolean) },
      yearOfBirth: { type: new GraphQLNonNull(GraphQLInt) },
      userId: { type: new GraphQLNonNull(UUIDType) },
      memberTypeId: { type: new GraphQLNonNull(MemberTypeIdEnum) },
    },
  });

  const ChangeProfileInput = new GraphQLInputObjectType({
    name: 'ChangeProfileInput',
    fields: {
      isMale: { type: GraphQLBoolean },
      yearOfBirth: { type: GraphQLInt },
      memberTypeId: { type: MemberTypeIdEnum },
    },
  });

  const RootQueryType = new GraphQLObjectType({
    name: 'RootQueryType',
    fields: {
      memberTypes: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(MemberTypeType))),
        resolve: async () => {
          return prisma.memberType.findMany();
        },
      },
      memberType: {
        type: MemberTypeType,
        args: {
          id: { type: new GraphQLNonNull(MemberTypeIdEnum) },
        },
        resolve: async (_parent, args: MemberTypeIdArgs) => {
          return prisma.memberType.findUnique({
            where: { id: args.id },
          });
        },
      },
      users: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(UserType))),
        resolve: async (_parent, _args: unknown, context: { loaders: Loaders }, info: GraphQLResolveInfo) => {
          // Check which subscription fields are needed
          const subscriptionFields = getSubscriptionFields(info);

          // Build include object based on what's needed
          const includeObj: { userSubscribedTo?: boolean; subscribedToUser?: boolean } = {};
          if (subscriptionFields.userSubscribedTo) {
            includeObj.userSubscribedTo = true;
          }
          if (subscriptionFields.subscribedToUser) {
            includeObj.subscribedToUser = true;
          }

          // Fetch users with selected subscriptions
          const users = await prisma.user.findMany({
            include: Object.keys(includeObj).length > 0 ? includeObj : undefined,
          });

          // Pre-populate the userLoader cache
          for (const user of users) {
            context.loaders.userLoader.prime(user.id, user);
          }

          return users;
        },
      },
      user: {
        type: UserType,
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
        },
        resolve: async (_parent, args: IdArgs, context: { loaders: Loaders }) => {
          return context.loaders.userLoader.load(args.id);
        },
      },
      posts: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(PostType))),
        resolve: async () => {
          return prisma.post.findMany();
        },
      },
      post: {
        type: PostType,
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
        },
        resolve: async (_parent, args: IdArgs) => {
          return prisma.post.findUnique({
            where: { id: args.id },
          });
        },
      },
      profiles: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(ProfileType))),
        resolve: async () => {
          return prisma.profile.findMany();
        },
      },
      profile: {
        type: ProfileType,
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
        },
        resolve: async (_parent, args: IdArgs) => {
          return prisma.profile.findUnique({
            where: { id: args.id },
          });
        },
      },
    },
  });

  const MutationsType = new GraphQLObjectType({
    name: 'Mutations',
    fields: {
      createUser: {
        type: new GraphQLNonNull(UserType),
        args: {
          dto: { type: new GraphQLNonNull(CreateUserInput) },
        },
        resolve: async (_parent, args: CreateUserArgs) => {
          return prisma.user.create({
            data: args.dto,
          });
        },
      },
      createProfile: {
        type: new GraphQLNonNull(ProfileType),
        args: {
          dto: { type: new GraphQLNonNull(CreateProfileInput) },
        },
        resolve: async (_parent, args: CreateProfileArgs) => {
          return prisma.profile.create({
            data: args.dto,
          });
        },
      },
      createPost: {
        type: new GraphQLNonNull(PostType),
        args: {
          dto: { type: new GraphQLNonNull(CreatePostInput) },
        },
        resolve: async (_parent, args: CreatePostArgs) => {
          return prisma.post.create({
            data: args.dto,
          });
        },
      },
      changePost: {
        type: new GraphQLNonNull(PostType),
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
          dto: { type: new GraphQLNonNull(ChangePostInput) },
        },
        resolve: async (_parent, args: ChangePostArgs) => {
          return prisma.post.update({
            where: { id: args.id },
            data: args.dto,
          });
        },
      },
      changeProfile: {
        type: new GraphQLNonNull(ProfileType),
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
          dto: { type: new GraphQLNonNull(ChangeProfileInput) },
        },
        resolve: async (_parent, args: ChangeProfileArgs) => {
          return prisma.profile.update({
            where: { id: args.id },
            data: args.dto,
          });
        },
      },
      changeUser: {
        type: new GraphQLNonNull(UserType),
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
          dto: { type: new GraphQLNonNull(ChangeUserInput) },
        },
        resolve: async (_parent, args: ChangeUserArgs) => {
          return prisma.user.update({
            where: { id: args.id },
            data: args.dto,
          });
        },
      },
      deleteUser: {
        type: new GraphQLNonNull(GraphQLString),
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
        },
        resolve: async (_parent, args: IdArgs) => {
          await prisma.user.delete({
            where: { id: args.id },
          });
          return args.id;
        },
      },
      deletePost: {
        type: new GraphQLNonNull(GraphQLString),
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
        },
        resolve: async (_parent, args: IdArgs) => {
          await prisma.post.delete({
            where: { id: args.id },
          });
          return args.id;
        },
      },
      deleteProfile: {
        type: new GraphQLNonNull(GraphQLString),
        args: {
          id: { type: new GraphQLNonNull(UUIDType) },
        },
        resolve: async (_parent, args: IdArgs) => {
          await prisma.profile.delete({
            where: { id: args.id },
          });
          return args.id;
        },
      },
      subscribeTo: {
        type: new GraphQLNonNull(GraphQLString),
        args: {
          userId: { type: new GraphQLNonNull(UUIDType) },
          authorId: { type: new GraphQLNonNull(UUIDType) },
        },
        resolve: async (_parent, args: SubscribeArgs) => {
          await prisma.subscribersOnAuthors.create({
            data: {
              subscriberId: args.userId,
              authorId: args.authorId,
            },
          });
          return args.authorId;
        },
      },
      unsubscribeFrom: {
        type: new GraphQLNonNull(GraphQLString),
        args: {
          userId: { type: new GraphQLNonNull(UUIDType) },
          authorId: { type: new GraphQLNonNull(UUIDType) },
        },
        resolve: async (_parent, args: SubscribeArgs) => {
          await prisma.subscribersOnAuthors.delete({
            where: {
              subscriberId_authorId: {
                subscriberId: args.userId,
                authorId: args.authorId,
              },
            },
          });
          return args.authorId;
        },
      },
    },
  });

  const schema = new GraphQLSchema({
    query: RootQueryType,
    mutation: MutationsType,
  });

  fastify.route({
    url: '/',
    method: 'POST',
    schema: {
      ...createGqlResponseSchema,
      response: {
        200: gqlResponseSchema,
      },
    },
    async handler(req) {
      const { query, variables } = req.body;

      // Create fresh loaders for this request
      const loaders = createLoaders();

      // Parse the query
      const document = parse(query);

      // Validate with depth limit
      const validationErrors = validate(schema, document, [depthLimit(5)]);

      if (validationErrors.length > 0) {
        return {
          errors: validationErrors,
        };
      }

      // Execute the query with context containing loaders
      const result = await execute({
        schema,
        document,
        variableValues: variables,
        contextValue: { loaders },
      });

      return result;
    },
  });
};

export default plugin;
