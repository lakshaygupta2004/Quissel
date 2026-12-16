const User = require("../Models/User.js");
const { profileUpdate } = require("../middleware/profileUpdate");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const Conversation = require("../Models/Conversation.js");
const ObjectId = require("mongoose").Types.ObjectId;
const cloudinary = require("cloudinary").v2;
const imageupload = require("../config/imageupload.js");
const nodemailer = require("nodemailer");
const dotenv = require("dotenv");
dotenv.config({ path: "./.env" });
const JWT_SECRET = process.env.JWT_SECRET;

let mailTransporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL,
    pass: process.env.PASSWORD,
  },
});

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_ClOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const register = async (req, res) => {
  try {
    console.log("register request received");

    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({
        error: "Please fill all the fields",
      });
    }

    if (email.endsWith("bot")) {
      return res.status(400).json({
        error: "Invalid email",
      });
    }

    const user = await User.findOne({
      email: email,
    });

    if (user) {
      return res.status(400).json({
        error: "User already exists",
      });
    }
    var imageUrl = `https://ui-avatars.com/api/?name=${name}&background=random&bold=true`;

    const salt = await bcrypt.genSalt(10);
    const secPass = await bcrypt.hash(password, salt);

    const newUser = new User({
      name,
      email,
      password: secPass,
      profilePic: imageUrl,
      about: "Hello World!!",
    });

    await newUser.save();

    const us = await User.findOne({ email: email }).select("+password");
    us._id = new ObjectId();
    us.name = "AI Chatbot";
    us.email = email + "bot";
    us.about = "I am an AI Chatbot to help you";
    us.profilePic =
      "https://play-lh.googleusercontent.com/Oe0NgYQ63TGGEr7ViA2fGA-yAB7w2zhMofDBR3opTGVvsCFibD8pecWUjHBF_VnVKNdJ";
    await User.insertMany(us);

    const bot = await User.findOne({ email: email + "bot" });

    const newConversation = new Conversation({
      members: [newUser._id, bot._id],
    });

    await newConversation.save();

    const data = {
      user: {
        id: newUser.id,
      },
    };

    const authtoken = jwt.sign(data, JWT_SECRET);
    res.json({
      authtoken,
    });
  } catch (error) {
    console.error(error.message);
    res.status(500).send("Internal Server Error");
  }
};

const login = async (req, res) => {
  console.log("login request received");

  try {
    const { email, password, otp } = req.body;

    if (typeof email !== "string" || (typeof password !== "string" && typeof otp !== "string" && typeof otp !== "number")) {
      return res.status(400).json({
        error: "Please fill all the fields",
      });
    }

    const user = await User.findOne({
      email: email,
    }).select("+password");

    if (!user) {
      return res.status(400).json({
        error: "Invalid Credentials",
      });
    }
    console.log("hii");
    if (otp !== undefined && otp !== "") {
      const code = String(otp);
      if (!/^\d{6}$/.test(code)) {
        return res.status(400).json({ error: "Invalid otp" });
      }
      const now = new Date();
      const result = await User.updateOne(
        { _id: user._id, otp: code, otpExpiresAt: { $gt: now }, otpAttempts: { $lt: 5 } },
        { $set: { otp: "" }, $unset: { otpExpiresAt: 1 } }
      );
      if (result.modifiedCount !== 1) {
        await User.updateOne(
          { _id: user._id, otpExpiresAt: { $gt: now }, otpAttempts: { $lt: 5 } },
          { $inc: { otpAttempts: 1 } }
        );
        return res.status(400).json({ error: "Invalid otp" });
      }
    } else {
      const passwordCompare = await bcrypt.compare(password, user.password);
      if (!passwordCompare) {
        return res.status(400).json({
          error: "Invalid Credentials",
        });
      }
    }

    const data = {
      user: {
        id: user.id,
      },
    };

    const authtoken = jwt.sign(data, JWT_SECRET);
    res.json({
      authtoken,
      user: {
        _id: user.id,
        name: user.name,
        email: user.email,
        profilePic: user.profilePic,
      },
    });
  } catch (error) {
    console.error(error.message);
    res.status(500).send("Internal Server Error");
  }
};

const authUser = async (req, res) => {
  const token = req.header("auth-token");
  if (!token) {
    res.status(401).send("Please authenticate using a valid token");
  }

  try {
    const data = jwt.verify(token, JWT_SECRET);

    if (!data) {
      return res.status(401).send("Please authenticate using a valid token");
    }

    const user = await User.findById(data.user.id).select("-password");
    res.json(user);
  } catch (error) {
    console.error(error.message);
    res.status(500).send("Internal Server Error");
  }
};

const getNonFriendsList = async (req, res) => {
  try {
    // find all friends(all other members in conversations) and user whose email not endswith bot
    const conversations = await Conversation.find({
      members: { $in: [req.user.id] },
    });

    const users = await User.find({
      _id: { $nin: conversations.flatMap((c) => c.members) },
      email: { $not: /bot$/ },
    });

    res.json(users);
  } catch (error) {
    res.status(500).send("Internal Server Error");
  }
};

const updateprofile = async (req, res) => {
  try {
    const dbuser = await User.findById(req.user.id).select("+password");
    if (!dbuser) return res.status(404).json({ error: "User not found" });
    const update = profileUpdate(req.body);

    if (req.body.newpassword) {
      if (typeof req.body.oldpassword !== "string" ||
          typeof req.body.newpassword !== "string" ||
          req.body.newpassword.length < 6) {
        return res.status(400).json({ error: "Invalid password" });
      }
      const passwordCompare = await bcrypt.compare(req.body.oldpassword, dbuser.password);
      if (!passwordCompare) {
        return res.status(400).json({ error: "Invalid Credentials" });
      }
      update.password = await bcrypt.hash(req.body.newpassword, 10);
    }
    await User.findByIdAndUpdate(req.user.id, { $set: update }, { runValidators: true });
    res.status(200).json({ message: "Profile Updated" });
  } catch (error) {
    res.status(500).send("Internal Server Error");
  }
};

const sendotp = async (req, res) => {
  try {
    console.log("sendotp request received");
    const { email } = req.body;
    if (typeof email !== "string") return res.status(400).json({ error: "Invalid email" });
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({
        error: "User not found",
      });
    }
    const otp = require("node:crypto").randomInt(100000, 1000000);
    const now = new Date();
    const issued = await User.updateOne(
      { _id: user._id, $or: [{ otpIssuedAt: { $exists: false } }, { otpIssuedAt: { $lt: new Date(now.getTime() - 60000) } }] },
      { $set: { otp: String(otp), otpIssuedAt: now, otpExpiresAt: new Date(now.getTime() + 300000), otpAttempts: 0 } }
    );
    if (!issued.modifiedCount) return res.status(429).json({ error: "Please wait before requesting another OTP" });

    let mailDetails = {
      from: process.env.EMAIL,
      to: email,
      subject: "Login with your Otp",

      html: `<!DOCTYPE html>
      <html lang="en">
      <head>
          <title>Otp for Login</title>
          <style>
              .container {
                  width: 50%;
                  margin: 0 auto;
                  background: #f4f4f4;
                  padding: 20px;
              }
              h1 {
                  text-align: center;
              }
    
          </style> 
      </head>
      <body>
              <strong><h1>Quissel - where every chat counts</h1></strong>
          <div class="container">
              <h2>Your Otp is</h2>
              <strong><p>${otp}</p><strong>
              <p>Use this Otp to login</p>
          </div>
      </body>
      </html>`,
    };

    await mailTransporter.sendMail(mailDetails);
    res.status(200).json({ message: "OTP sent" });
  } catch (error) {
    console.error(error.message);
    res.status(500).send("Internal Server Error");
  }
};

module.exports = {
  register,
  login,
  getNonFriendsList,
  authUser,
  updateprofile,
  sendotp,
};
