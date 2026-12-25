"use client";
import { ProfileView } from "@/components/profile-view";
import { useMe } from "@/components/providers";
export default function Profile() { return <ProfileView username={useMe().username} />; }
