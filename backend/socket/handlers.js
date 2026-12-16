const Conversation = require("../Models/Conversation.js");
const User = require("../Models/User.js");
const Message = require("../Models/Message.js");
const { socketIdentity, conversationFilter, mayDeleteFrom } = require("../middleware/conversationAccess.js");
const {
  getAiResponse,
  sendMessageHandler,
  deleteMessageHandler,
} = require("../Controllers/message_controller.js");

module.exports = (io, socket) => {
  let currentUserId = null;
  const on = (event, handler) => socket.on(event, (...args) => {
    Promise.resolve().then(() => handler(...args)).catch(() => socket.emit("operation-error", { error: "Request failed" }));
  });
  const memberConversation = async roomId => {
    const filter = conversationFilter(roomId, currentUserId);
    return filter && Conversation.findOne(filter);
  };


  // Setup user in a room
  on("setup", async (data) => {
    const id = socketIdentity(data?.token);
    if (!id || (currentUserId && currentUserId !== id)) return socket.emit("operation-error", { error: "Authentication required" });
    if (currentUserId === id) return;
    currentUserId = id;
    socket.join(id);
    console.log("User joined personal room", id);
    socket.emit("user setup", id);

    // change isOnline to true
    await User.findByIdAndUpdate(id, { isOnline: true });

    const conversations = await Conversation.find({
      members: { $in: [id] },
    });

    conversations.forEach((conversation) => {
      const sock = io.sockets.adapter.rooms.get(conversation.id);
      if (sock) {
        console.log("Other user is online is sent to: ", id);
        io.to(conversation.id).emit("receiver-online", {});
      }
    });
  });

  // Join chat room
  on("join-chat", async (data) => {
    const { roomId, userId } = data;
    if (!currentUserId || userId !== currentUserId) return;

    console.log("User joined chat room", roomId);
    const conv = await memberConversation(roomId);
    if (!conv) return;
    socket.join(roomId);

    // set joined user unread to 0
    conv.unreadCounts = conv.unreadCounts.map((unread) => {
      if (unread.userId == userId) {
        unread.count = 0;
      }
      return unread;
    });
    await conv.save({ timestamps: false });

    io.to(roomId).emit("user-joined-room", userId);
  });

  // Leave chat room
  on("leave-chat", (room) => {
    if (room !== currentUserId) socket.leave(room);
  });

  const handleSendMessage = async (data) => {
    console.log("Received message: ");

    var isSentToBot = false;

    const { conversationId, senderId, text, imageUrl } = data;
    if (!currentUserId || senderId !== currentUserId || !socket.rooms.has(conversationId)) return;
    const filter = conversationFilter(conversationId, currentUserId);
    if (!filter) return;
    const conversation = await Conversation.findOne(filter).populate("members");
    if (!conversation) return;

    // processing for AI chatbot
    for (const member of conversation.members) {
      if (member._id != senderId && member.email.endsWith("bot")) {
        // this member is a bot
        isSentToBot = true;
        // send typing event
        io.to(conversationId).emit("typing", { typer: member._id.toString() });
        // generating AI response

        const mockUserMessage = {
          id_: Date.now().toString(),
          conversationId: conversationId,
          senderId: senderId,
          text: text,
          seenBy: [
            {
              user: member._id.toString(),
              seenAt: new Date(),
            },
          ],
          imageUrl: imageUrl,
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        io.to(conversationId).emit("receive-message", mockUserMessage);

        const responseMessage = await getAiResponse(
          text,
          senderId,
          conversationId
        );

        if (responseMessage && typeof responseMessage === "object") {
          io.to(conversationId).emit("receive-message", responseMessage);
        }
        io.to(conversationId).emit("stop-typing", {
          typer: member._id.toString(),
        });
      }
    }

    if (isSentToBot) {
      return;
    }

    // processing for personal chat
    const receiverId = conversation.members.find(
      (member) => member._id != senderId
    )._id;

    const receiverPersonalRoom = io.sockets.adapter.rooms.get(
      receiverId.toString()
    );

    let isReceiverInsideChatRoom = false;

    if (receiverPersonalRoom) {
      const receiverSid = Array.from(receiverPersonalRoom)[0];
      isReceiverInsideChatRoom = io.sockets.adapter.rooms
        .get(conversationId)
        ?.has(receiverSid) ?? false;
    }

    const message = await sendMessageHandler({
      text,
      imageUrl,
      senderId,
      conversationId,
      receiverId,
      isReceiverInsideChatRoom,
    });

    io.to(conversationId).emit("receive-message", message);

    // sending notification to receiver
    if (!isReceiverInsideChatRoom) {
      console.log("Emitting new message to: ", receiverId.toString());
      io.to(receiverId.toString()).emit("new-message-notification", message);
    }
  };

  // Send message
  on("send-message", handleSendMessage);

  const handleDeleteMessage = async (data) => {
    const { messageId, deleteFrom, conversationId } = data;
    if (!currentUserId || !socket.rooms.has(conversationId)) return;
    const conversation = await memberConversation(conversationId);
    if (!conversation) return;
    const message = await Message.findOne({ _id: messageId, conversationId });
    if (!mayDeleteFrom(message, currentUserId, conversation.members.map(String), deleteFrom)) return;
    const deleted = await deleteMessageHandler({ messageId, deleteFrom });
    if (deleted && deleteFrom.length > 1) {
      io.to(conversationId).emit("message-deleted", data);
    }
  };

  // Send message
  on("delete-message", handleDeleteMessage);

  // Typing indicator
  on("typing", (data) => {
    if (!currentUserId || data.typer !== currentUserId || !socket.rooms.has(data.conversationId)) return;
    io.to(data.conversationId).emit("typing", data);
  });

  // Stop typing indicator
  on("stop-typing", (data) => {
    if (!currentUserId || data.typer !== currentUserId || !socket.rooms.has(data.conversationId)) return;
    io.to(data.conversationId).emit("stop-typing", data);
  });

  // Disconnect
  on("disconnect", async () => {
    if (!currentUserId) return;
    console.log("A user disconnected", currentUserId, socket.id);
    try {
      await User.findByIdAndUpdate(currentUserId, {
        isOnline: false,
        lastSeen: new Date(),
      });
    } catch (error) {
      console.error("Error updating user status on disconnect:", error);
    }

    const conversations = await Conversation.find({
      members: { $in: [currentUserId] },
    });

    conversations.forEach((conversation) => {
      const sock = io.sockets.adapter.rooms.get(conversation.id);
      if (sock) {
        console.log("Other user is offline is sent to: ", currentUserId);
        io.to(conversation.id).emit("receiver-offline", {});
      }
    });
  });
};
